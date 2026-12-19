<script setup>
import { ref, computed, onMounted, onUnmounted, watch, nextTick } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useAppStore } from '../stores/app.js'
import { useDialogStore } from '../stores/dialog.js'
import Icon from '../components/Icon.vue'
import PageHeader from '../components/PageHeader.vue'
import GlassUploader from '../components/GlassUploader.vue'
import ItemArt from '../components/ItemArt.vue'
import ItemAssetCard from '../components/ItemAssetCard.vue'
import { useSortable, sortByOrder } from '../lib/sortable.js'
import Modal from '../components/GlassBottomSheet.vue'
import EntitySearchDialog from '../components/EntitySearchDialog.vue'
import EntityRelationsPanel from '../components/EntityRelationsPanel.vue'
import EmptyState from '../components/EmptyState.vue'
import CategoryManager from '../components/CategoryManager.vue'
import { BI_LINK_TYPES } from '../lib/bilink.js'
import { isBook, isMedia } from '../lib/kinds.js'
import { fetchLinkCover, faviconFor, coverFallback, fetchProductMeta } from '../lib/cover.js'
import { detectPlatform, normalizeImportUrl, cleanImportedTitle } from '../lib/linkImport.js'

const store = useAppStore()
const dialog = useDialogStore()
const route = useRoute()
const router = useRouter()
// 右下角全局 FAB：在本页注册「添加物品 / 收藏」（跟随当前子页）
onMounted(() => {
  store.setQuickAdd(() => { showAdd.value = true })
  // v3.1.2：PWA 系统分享进入时自动打开物品链接导入
  if (route.query.import === 'share') {
    const link = normalizeImportUrl(String(route.query.url || route.query.text || route.query.title || ''))
    if (link) {
      sub.value = 'item'
      showAdd.value = true
      importUrl.value = link
      nextTick(() => parseImportLink(link))
      router.replace({ path: '/backpack', query: {} })
    }
  }
})
onUnmounted(() => store.setQuickAdd(null))
const sub = ref(route.query.sub === 'collection' ? 'collection' : 'item')
const view = ref('grid')
const showAdd = ref(false)
// 「分类」已废弃：统一走标签过滤（数据层 category 保留兼容旧数据，仅展示不再录入）
function blankForm() {
  return { name: '', count: 1, description: '', cover: '', tags: '', url: '', fileMeta: null, price: '', purchaseDate: '', retired: false, sourceUrl: '' }
}
const form = ref(blankForm())
// v3.1.2：轻量版链接导入（物品 / 收藏共用）
const importUrl = ref('')
const importBusy = ref(false)
const importMsg = ref('')
const importWarn = ref(false)
const importMeta = ref(null)
const importInputRef = ref(null)
const importPlatform = computed(() => detectPlatform(importUrl.value))
function resetImport() {
  importUrl.value = ''
  importBusy.value = false
  importMsg.value = ''
  importWarn.value = false
  importMeta.value = null
}
watch(showAdd, (open) => {
  if (!open) {
    resetImport()
    form.value = blankForm()
  }
})
// 物品 / 收藏切换时清理已关闭弹窗里的残留表单，避免跨标签带入上一条数据
watch(sub, () => {
  resetImport()
  if (!showAdd.value) form.value = blankForm()
})
function openImport() {
  showAdd.value = true
  nextTick(() => importInputRef.value && importInputRef.value.focus())
}
function appendImportTag(label) {
  if (!label || label === '网页链接' || label === '图片链接') return
  const arr = String(form.value.tags || '').split(/[\s,，]+/).filter(Boolean)
  if (!arr.includes(label)) arr.push(label)
  form.value.tags = arr.join(' ')
}
async function parseImportLink(rawOverride) {
  if (importBusy.value) return
  const raw = normalizeImportUrl(rawOverride !== undefined ? rawOverride : importUrl.value)
  if (!raw) {
    importMsg.value = '请输入有效的 http(s) 链接'
    importWarn.value = true
    return
  }
  importUrl.value = raw
  importBusy.value = true
  importMsg.value = '正在解析链接…'
  importWarn.value = false
  importMeta.value = null
  let meta = null
  try {
    meta = await fetchProductMeta(raw)
  } catch (e) {
    meta = { ok: false, error: '解析服务异常' }
  }
  importBusy.value = false
  if (!meta || !meta.ok) {
    // 解析失败：保留链接供手动补全，不阻塞保存
    if (sub.value === 'item') form.value.sourceUrl = raw
    else form.value.url = raw
    importMsg.value = `未能自动获取：${(meta && meta.error) || '页面不可访问'}，已填入链接，请手动补全`
    importWarn.value = true
    return
  }
  importMeta.value = meta
  const source = meta.url || raw
  const title = cleanImportedTitle(meta.title)
  const hasPrice = meta.price !== null && meta.price !== undefined && meta.price !== '' && Number.isFinite(Number(meta.price))
  const platLabel = meta.platformLabel || importPlatform.value.label
  if (sub.value === 'item') {
    if (title) form.value.name = title
    if (hasPrice) form.value.price = Number(meta.price)
    if (meta.image) form.value.cover = meta.image
    form.value.sourceUrl = source
    appendImportTag(platLabel)
    if (!form.value.description) form.value.description = `来源：${raw}`
  } else {
    if (title) form.value.name = title
    if (hasPrice) form.value.price = Number(meta.price)
    if (meta.image) form.value.cover = meta.image
    form.value.url = source
    appendImportTag(platLabel)
    if (!form.value.description) form.value.description = `来源：${raw}`
  }
  const dup = sub.value === 'item'
    ? (store.live.items || []).some((x) => x.sourceUrl === source || x.sourceUrl === raw)
    : (store.live.collections || []).some((x) => x.url === source || x.url === raw)
  const bits = []
  if (title) bits.push('标题')
  if (hasPrice) bits.push(`价格 ¥${Number(meta.price).toLocaleString('zh-CN', { maximumFractionDigits: 2 })}`)
  if (meta.image) bits.push('封面')
  if (!bits.length) bits.push('链接')
  importMsg.value = `已解析并填入${bits.join('、')}${dup ? ' · 该链接可能已导入过' : ''}`
  importWarn.value = dup
}
function onImportPaste() {
  setTimeout(() => {
    const link = normalizeImportUrl(importUrl.value)
    if (link) parseImportLink(link)
  }, 0)
}
const tagFilter = ref('')
const kw = ref('')
const coverBusy = ref(false)
// 链接封面：失焦 / 粘贴后自动抓取，仅填空封面；失败回退 favicon，不阻塞保存
const linkBusyTarget = ref(null)
// 同一表单同一链接只发一次请求（粘贴后紧跟失焦时不重复抓取）
const linkPending = new WeakMap()
let linkSeq = 0

async function autoCoverFromUrl(target, url) {
  if (!target) return
  const link = String(url || '').trim()
  if (!/^https?:\/\//i.test(link)) return
  if (String(target.cover || '').trim()) return
  if (linkPending.get(target) === link) return
  linkPending.set(target, link)
  const seq = ++linkSeq
  linkBusyTarget.value = target
  let image = null
  try {
    image = await fetchLinkCover(link)
  } finally {
    if (linkPending.get(target) === link) linkPending.delete(target)
  }
  if (linkBusyTarget.value === target) linkBusyTarget.value = null
  if (seq !== linkSeq) return
  // 抓取期间用户可能已手动填写 / 上传封面，此时绝不覆盖
  if (!String(target.cover || '').trim()) {
    const fallback = faviconFor(link)
    if (image) target.cover = image
    else if (fallback) target.cover = fallback
  }
}
function onUrlBlur(target) {
  autoCoverFromUrl(target, target && target.url)
}
function onUrlPaste(target, e) {
  const text = e && e.clipboardData ? e.clipboardData.getData('text') : ''
  if (!/^https?:\/\//i.test(String(text || '').trim())) return
  // v-model 在 paste 之后才写入，延后一拍再读取
  setTimeout(() => autoCoverFromUrl(target, target && target.url), 0)
}

const items = computed(() => {
  let list = sortByOrder(store.live.items)
  const q = kw.value.trim().toLowerCase()
  if (q) list = list.filter((x) => (x.name || '').toLowerCase().includes(q) || (x.description || '').toLowerCase().includes(q) || (x.tags || []).join(' ').toLowerCase().includes(q))
  if (tagFilter.value) list = list.filter((x) => (x.tags || []).includes(tagFilter.value))
  if (catFilter.value) list = list.filter((x) => (x.category || '') === catFilter.value)
  return list
})
// 背包收藏只收通用链接 / 文件 / 灵感；图书归书架、影视动漫音乐游戏归媒体库
const generalCollections = computed(() => (store.live.collections || []).filter((x) => !isMedia(x) && !isBook(x)))
const collections = computed(() => {
  let list = sortByOrder(generalCollections.value)
  const q = kw.value.trim().toLowerCase()
  if (q) list = list.filter((x) => (x.title || '').toLowerCase().includes(q) || (x.description || '').toLowerCase().includes(q) || (x.url || '').toLowerCase().includes(q) || (x.tags || []).join(' ').toLowerCase().includes(q))
  if (tagFilter.value) list = list.filter((x) => (x.tags || []).includes(tagFilter.value))
  if (catFilter.value) list = list.filter((x) => (x.category || '') === catFilter.value)
  return list
})
// 长列表分批渲染：首屏 24 条，其余「加载更多」
const PAGE = 24
const visibleCount = ref(PAGE)
const shownItems = computed(() => items.value.slice(0, visibleCount.value))
const shownCollections = computed(() => collections.value.slice(0, visibleCount.value))
const hasMoreItems = computed(() => items.value.length > visibleCount.value)
const hasMoreCollections = computed(() => collections.value.length > visibleCount.value)
function loadMore() { visibleCount.value += PAGE }
const catFilter = ref('')
watch([kw, tagFilter, catFilter, sub, view], () => { visibleCount.value = PAGE; if (batchMode.value) exitBatch() })

// v3.1.1：物品/收藏拖动排序（筛选或搜索时禁用，避免误改隐藏项顺序）
const itemListRef = ref(null)
const collectionListRef = ref(null)
const catRowRef = ref(null)
// v3.2.0：批量管理（多选 / 批量加标签 / 批量删除）
const batchMode = ref(false)
const selected = ref(new Set())
const batchTag = ref('')
const batchPool = computed(() => (sub.value === 'item' ? shownItems.value : shownCollections.value))
const batchAllSelected = computed(() => batchPool.value.length > 0 && batchPool.value.every((x) => selected.value.has(x.id)))
function toggleSelect(id) {
  if (selected.value.has(id)) selected.value.delete(id); else selected.value.add(id)
  selected.value = new Set(selected.value)
}
function toggleSelectAll() { selected.value = batchAllSelected.value ? new Set() : new Set(batchPool.value.map((x) => x.id)) }
function exitBatch() { batchMode.value = false; selected.value = new Set(); batchTag.value = ''; visibleCount.value = PAGE }
function toggleBatch() {
  if (batchMode.value) { exitBatch(); return }
  const cnt = sub.value === 'item' ? items.value.length : collections.value.length
  if (!cnt) { store.showToast('当前没有可批量管理的条目'); return }
  selected.value = new Set()
  visibleCount.value = cnt
  batchMode.value = true
}
function batchAddTag() {
  const tag = batchTag.value.trim().slice(0, 30)
  if (!tag) return
  if (!selected.value.size) { store.showToast('请先选择条目'); return }
  const kind = sub.value === 'item' ? 'item' : 'collection'
  const pool = kind === 'item' ? (store.live.items || []) : (store.live.collections || [])
  let n = 0
  selected.value.forEach((id) => {
    const rec = pool.find((x) => x.id === id)
    if (!rec) return
    const cur = Array.isArray(rec.tags) ? rec.tags : []
    if (cur.includes(tag)) return
    const r = kind === 'item' ? store.updateItem(id, { tags: [...cur, tag] }) : store.updateCollection(id, { tags: [...cur, tag] })
    if (r && r.ok) n++
  })
  store.showToast(n ? `已为 ${n} 项添加标签「${tag}」` : `所选条目已有标签「${tag}」`)
  batchTag.value = ''
}
function batchRemoveTag() {
  const tag = batchTag.value.trim().slice(0, 30)
  if (!tag) return
  if (!selected.value.size) { store.showToast('请先选择条目'); return }
  const kind = sub.value === 'item' ? 'item' : 'collection'
  const pool = kind === 'item' ? (store.live.items || []) : (store.live.collections || [])
  let n = 0
  selected.value.forEach((id) => {
    const rec = pool.find((x) => x.id === id)
    if (!rec) return
    const cur = Array.isArray(rec.tags) ? rec.tags : []
    if (!cur.includes(tag)) return
    const next = cur.filter((t) => t !== tag)
    const r = kind === 'item' ? store.updateItem(id, { tags: next }) : store.updateCollection(id, { tags: next })
    if (r && r.ok) n++
  })
  store.showToast(n ? `已为 ${n} 项移除标签「${tag}」` : `所选条目没有标签「${tag}」`)
  batchTag.value = ''
}
async function batchDelete() {
  const n = selected.value.size
  if (!n) { store.showToast('请先选择条目'); return }
  const kind = sub.value === 'item' ? 'item' : 'collection'
  const ok = await dialog.confirm({ title: '批量删除', message: `所选 ${n} 项${kind === 'item' ? '物品' : '收藏'}将移入回收站（30 天内可恢复）。`, danger: true, confirmText: '删除' })
  if (!ok) return
  selected.value.forEach((id) => { if (kind === 'item') store.deleteItem(id); else store.deleteCollection(id) })
  store.showToast(`已移入回收站 ${n} 项`)
  exitBatch()
}

const dragDisabled = computed(() => batchMode.value || !!kw.value.trim() || !!tagFilter.value || items.value.length <= visibleCount.value || collections.value.length <= visibleCount.value)
const currentCategories = computed(() => (sub.value === 'item' ? store.live.itemCategories : store.live.collectionCategories) || [])
function applyReorder(kind, ids) {
  if (kw.value.trim() || tagFilter.value) return
  store.pushHistory()
  store.reorderEntities(kind, ids)
  store.showToast('顺序已更新')
}
useSortable(itemListRef, { disabled: () => batchMode.value || !!kw.value.trim() || !!tagFilter.value || sub.value !== 'item', onReorder: (ids) => applyReorder('item', ids) })
useSortable(collectionListRef, { disabled: () => batchMode.value || !!kw.value.trim() || !!tagFilter.value || sub.value !== 'collection', onReorder: (ids) => applyReorder('collection', ids) })
useSortable(catRowRef, {
  disabled: () => !!kw.value.trim() || !!tagFilter.value,
  onReorder: (ids) => {
    store.pushHistory()
    store.reorderCategories(sub.value === 'item' ? 'item' : 'collection', ids)
    store.showToast('分类顺序已更新')
  }
})
// 二次编辑（点击已有卡片打开编辑，支持替换封面 / 信息）
const showEdit = ref(false)
const editKind = ref('item')
const editData = ref(null)
// 模块三：关联内容弹窗（双向绑定 + 画布语义连线）
const relShow = ref(false)
const relType = ref('item')
const relId = ref(null)
function openRel(type, id) { relType.value = type; relId.value = id; relShow.value = true }
const relatedForEdit = computed(() => (editData.value && editData.value.id ? store.relatedEntitiesFor(editKind.value === 'item' ? 'item' : 'collection', editData.value.id) : []))
function openEditItem(it) {
  editKind.value = 'item'
  editData.value = { id: it.id, name: it.name, count: it.count, description: it.description || '', cover: it.cover || '', tags: (it.tags || []).join(' '), price: it.price ?? '', purchaseDate: it.purchaseDate || '', retired: !!it.retired, retiredDate: it.retiredDate || '', sourceUrl: it.sourceUrl || '' }
  showEdit.value = true
}
function openEditCollection(c) {
  editKind.value = 'collection'
  editData.value = { id: c.id, name: c.title, url: c.url || '', description: c.description || '', cover: c.cover || '', tags: (c.tags || []).join(' '), fileMeta: c.fileMeta || null, price: c.price ?? '', purchaseDate: c.purchaseDate || '', retired: !!c.retired, retiredDate: c.retiredDate || '' }
  showEdit.value = true
}
function pickEditCover(f) {
  if (!f || !f.type.startsWith('image/')) { store.showToast('封面请选择图片文件'); return }
  const r = new FileReader()
  r.onload = () => { editData.value.cover = r.result }
  r.readAsDataURL(f)
}
function saveEdit() {
  if (!editData.value) return
  let r
  const asset = { price: editData.value.price, purchaseDate: editData.value.purchaseDate, retired: !!editData.value.retired, retiredDate: editData.value.retiredDate || '' }
  if (editKind.value === 'item') {
    r = store.updateItem(editData.value.id, { name: editData.value.name, count: Number(editData.value.count) || 1, description: editData.value.description, cover: editData.value.cover, tags: editData.value.tags, sourceUrl: editData.value.sourceUrl || '', ...asset })
  } else {
    r = store.updateCollection(editData.value.id, { title: editData.value.name, url: editData.value.url, description: editData.value.description, cover: editData.value.cover, tags: editData.value.tags, fileMeta: editData.value.fileMeta, ...asset })
  }
  if (!r.ok) return store.showToast(r.error)
  store.showToast('已更新'); showEdit.value = false
}
// 全部条目的标签并集（供过滤 chips）；标签池里新增但暂未使用的标签也展示
const allTags = computed(() => {
  const s = new Set()
  ;(store.data.backpackTags || []).forEach((t) => s.add(t))
  store.live.items.forEach((x) => (x.tags || []).forEach((t) => s.add(t)))
  generalCollections.value.forEach((x) => (x.tags || []).forEach((t) => s.add(t)))
  return Array.from(s)
})
watch(allTags, (list) => { if (tagFilter.value && !list.includes(tagFilter.value)) tagFilter.value = '' })
const tagMgrOpen = ref(false)

function mimeIcon(mime) {
  if (!mime) return 'star'
  if (mime.startsWith('image/')) return 'image'
  if (mime.startsWith('audio/')) return 'music'
  if (mime.startsWith('video/')) return 'video'
  if (mime === 'application/pdf') return 'file'
  return 'file'
}
const fmtSize = (n) => n > 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB'

function onCoverFile(f) {
  if (!f) return
  if (!f.type.startsWith('image/')) { store.showToast('封面请选择图片文件'); return }
  const r = new FileReader()
  r.onload = () => { form.value.cover = r.result }
  r.readAsDataURL(f)
}
// 收藏：上传任意文件 → 自动封面（图片本身 / 视频抽帧 / PDF 首页），失败可手动补
async function onCollectionFile(f) {
  if (!f) return
  if (f.size > 6 * 1048576) { store.showToast('文件过大（上限 6MB）'); return }
  coverBusy.value = true
  form.value.fileMeta = null; form.value.cover = ''; form.value.url = ''
  if (!form.value.name) form.value.name = f.name.replace(/\.[^.]+$/, '')
  const meta = { name: f.name, mime: f.type || 'application/octet-stream', size: f.size, dataUrl: '' }
  const finish = () => { form.value.fileMeta = meta; coverBusy.value = false }
  if (f.type.startsWith('image/')) {
    const r = new FileReader()
    r.onload = () => { meta.dataUrl = r.result; form.value.cover = r.result; finish() }
    r.onerror = finish
    r.readAsDataURL(f)
  } else if (f.type.startsWith('video/')) {
    const r = new FileReader()
    r.onload = () => {
      meta.dataUrl = r.result
      const v = document.createElement('video')
      v.muted = true; v.src = r.result
      v.onloadeddata = () => { v.currentTime = Math.min(1, (v.duration || 2) / 3) }
      v.onseeked = () => {
        try {
          const c = document.createElement('canvas')
          c.width = 320; c.height = Math.round(320 * (v.videoHeight / v.videoWidth) || 180)
          c.getContext('2d').drawImage(v, 0, 0, c.width, c.height)
          form.value.cover = c.toDataURL('image/jpeg', 0.8)
        } catch (e) { /* 跨域/解码失败则回退默认封面 */ }
        finish()
      }
      v.onerror = finish
    }
    r.onerror = finish
    r.readAsDataURL(f)
  } else if (f.type === 'application/pdf') {
    const r = new FileReader()
    r.onload = async () => {
      meta.dataUrl = r.result
      try {
        const pdfjs = await import('pdfjs-dist')
        const worker = await import('pdfjs-dist/build/pdf.worker.min.mjs?url')
        pdfjs.GlobalWorkerOptions.workerSrc = worker.default
        const doc = await pdfjs.getDocument({ data: r.result }).promise
        const page = await doc.getPage(1)
        const vp = page.getViewport({ scale: 0.5 })
        const c = document.createElement('canvas')
        c.width = vp.width; c.height = vp.height
        await page.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise
        form.value.cover = c.toDataURL('image/jpeg', 0.8)
      } catch (e) { store.showToast('PDF 首页封面提取失败，可手动上传封面') }
      finish()
    }
    r.onerror = finish
    r.readAsDataURL(f)
  } else {
    // 音频/文档等：存文件本体，封面交给用户手动上传
    const r = new FileReader()
    r.onload = () => { meta.dataUrl = r.result; finish() }
    r.onerror = finish
    r.readAsDataURL(f)
  }
}
function submit() {
  if (sub.value === 'item') {
    const r = store.addItem({ ...form.value, tags: form.value.tags })
    if (!r.ok) return store.showToast(r.error)
    store.showToast('已收入物品')
  } else {
    const r = store.addCollection({ ...form.value, title: form.value.name, tags: form.value.tags })
    if (!r.ok) return store.showToast(r.error)
    store.showToast('已添加收藏')
  }
  showAdd.value = false
  form.value = blankForm()
}
async function del(kind, id) {
  const ok = await dialog.confirm({ title: '确认删除', message: '该条目将移入回收站（30 天内可恢复）。', danger: true, confirmText: '删除' })
  if (!ok) return
  if (kind === 'item') store.deleteItem(id)
  else store.deleteCollection(id)
  store.showToast('已移入回收站')
}
</script>

<template>
  <div class="page wide" :class="{ 'has-batch-bar': batchMode }">
    <PageHeader title="背包" v-model:query="kw" placeholder="搜索名称 / 标签…"
      :subtitle="`共 ${store.live.items.length} 件物品 · ${generalCollections.length} 份收藏`">
      <template #actions>
        <button class="btn ghost li-open-btn" @click="openImport"><Icon name="link" :size="15" /> 链接导入</button>
        <button class="add-btn" @click="showAdd = true"><Icon name="plus" :size="16" /> 添加{{ sub === 'item' ? '物品' : '收藏' }}</button>
      </template>
      <template #filters>
        <div class="seg">
          <button :class="{ 'is-on': sub === 'item' }" @click="sub = 'item'">物品</button>
          <button :class="{ 'is-on': sub === 'collection' }" @click="sub = 'collection'">收藏</button>
        </div>
        <button class="chip" :class="{ 'is-on': !tagFilter }" @click="tagFilter = ''">全部</button>
        <button v-for="t in allTags" :key="t" class="chip" :class="{ 'is-on': tagFilter === t }" @click="tagFilter = tagFilter === t ? '' : t">
          <Icon name="tag" :size="12" /> {{ t }}
        </button>
      </template>
      <template #tools>
        <button class="chip" title="管理标签：新增 / 重命名 / 删除" @click="tagMgrOpen = true"><Icon name="tag" :size="13" /> 管理标签</button>
        <button class="chip" :class="{ 'is-on': batchMode }" @click="toggleBatch"><Icon name="layers" :size="14" /> {{ batchMode ? '退出批量' : '批量' }}</button>
        <button class="chip" @click="view = view === 'grid' ? 'list' : 'grid'">
          <Icon :name="view === 'grid' ? 'checklist' : 'grid'" :size="14" /> {{ view === 'grid' ? '列表' : '网格' }}
        </button>
      </template>
    </PageHeader>

    <!-- v3.1.1：分类筛选条（有分类数据时显示，支持拖动排序） -->
    <div v-if="currentCategories.length" class="chip-row bk-cat-row" ref="catRowRef">
      <button class="chip" :class="{ 'is-on': !catFilter }" @click="catFilter = ''">全部分类</button>
      <button v-for="c in currentCategories" :key="c.name" class="chip bk-cat-chip" :data-sort-id="c.name" :class="{ 'is-on': catFilter === c.name }" @click="catFilter = catFilter === c.name ? '' : c.name">
        <Icon name="tag" :size="12" /> {{ c.name }}
      </button>
    </div>

    <!-- 物品（已取消类型字段）：v3.1.1 卡片重做 + 本地自动配图 -->
    <template v-if="sub === 'item'">
      <div v-if="view === 'grid'" class="bk-grid" ref="itemListRef">
        <ItemAssetCard v-for="it in shownItems" :key="it.id" :data-sort-id="it.id" kind="item" :item="it" :selectable="batchMode" :selected="selected.has(it.id)" @toggle="toggleSelect(it.id)" @edit="openEditItem(it)" @delete="del('item', it.id)" />
      </div>
      <div v-else class="bk-list" ref="itemListRef">
        <ItemAssetCard v-for="it in shownItems" :key="it.id" :data-sort-id="it.id" kind="item" :item="it" compact :selectable="batchMode" :selected="selected.has(it.id)" @toggle="toggleSelect(it.id)" @edit="openEditItem(it)" @delete="del('item', it.id)" />
      </div>
      <div v-if="hasMoreItems" class="bk-more">
        <button class="btn ghost" @click="loadMore">加载更多（已显示 {{ shownItems.length }} / {{ items.length }}）</button>
      </div>
      <EmptyState v-if="!items.length" icon="backpack" title="背包还空着" subtitle="把值得收藏的物件都收进来吧">
        <button class="btn" @click="showAdd = true"><Icon name="plus" :size="16" /> 添加你的第一件物品</button>
      </EmptyState>
    </template>

    <!-- 收藏（支持图片/音频/视频/PDF/文档文件与链接）：同样使用本地自动配图兜底 -->
    <template v-else>
      <div v-if="view === 'grid'" class="bk-grid" ref="collectionListRef">
        <ItemAssetCard v-for="c in shownCollections" :key="c.id" :data-sort-id="c.id" kind="collection" :item="c" :selectable="batchMode" :selected="selected.has(c.id)" @toggle="toggleSelect(c.id)" @edit="openEditCollection(c)" @delete="del('collection', c.id)" />
      </div>
      <div v-else class="bk-list" ref="collectionListRef">
        <ItemAssetCard v-for="c in shownCollections" :key="c.id" :data-sort-id="c.id" kind="collection" :item="c" compact :selectable="batchMode" :selected="selected.has(c.id)" @toggle="toggleSelect(c.id)" @edit="openEditCollection(c)" @delete="del('collection', c.id)" />
      </div>
      <div v-if="hasMoreCollections" class="bk-more">
        <button class="btn ghost" @click="loadMore">加载更多（已显示 {{ shownCollections.length }} / {{ collections.length }}）</button>
      </div>
      <EmptyState v-if="!collections.length" icon="star" title="还没有收藏" subtitle="链接、文件或灵感，都先收在这里">
        <button class="btn" @click="showAdd = true"><Icon name="plus" :size="16" /> 添加你的第一份收藏</button>
      </EmptyState>
    </template>

    <!-- v3.2.0 批量操作栏 -->
    <div v-if="batchMode" class="batch-bar">
      <span>已选 {{ selected.size }} 项</span>
      <button class="btn sm ghost" :disabled="!batchPool.length" @click="toggleSelectAll">{{ batchAllSelected ? '取消全选' : '全选' }}</button>
      <input v-model="batchTag" list="bk-batch-tags" maxlength="30" placeholder="标签（可输入或选择）…" @keydown.enter.prevent="batchAddTag" />
      <datalist id="bk-batch-tags"><option v-for="t in allTags" :key="t" :value="t" /></datalist>
      <button class="btn sm" :disabled="!selected.size || !batchTag.trim()" @click="batchAddTag"><Icon name="tag" :size="13" /> 加标签</button>
      <button class="btn sm" :disabled="!selected.size || !batchTag.trim()" @click="batchRemoveTag"><Icon name="minus" :size="13" /> 移除标签</button>
      <button class="btn sm danger" :disabled="!selected.size" @click="batchDelete"><Icon name="trash" :size="13" /> 删除</button>
      <button class="btn sm ghost" @click="exitBatch">取消</button>
    </div>

    <Modal :title="sub === 'item' ? '添加物品' : '添加收藏'" :show="showAdd" @close="showAdd = false">
      <!-- v3.1.2：链接导入（物品/收藏共用） -->
      <div class="li-box">
        <div class="li-box-head">
          <span class="li-box-title"><Icon name="link" :size="14" /> 链接导入</span>
          <span v-if="importUrl.trim()" class="li-plat">{{ importPlatform.label }}</span>
        </div>
        <div class="li-row">
          <input ref="importInputRef" v-model="importUrl" class="li-input" placeholder="粘贴商品 / 网页 / 图片链接…" @paste="onImportPaste" @keydown.enter.prevent="parseImportLink()" />
          <button class="btn li-parse" :disabled="importBusy" @click="parseImportLink()">{{ importBusy ? '解析中…' : '解析' }}</button>
        </div>
        <div v-if="importMsg" class="li-msg" :class="{ warn: importWarn }">{{ importMsg }}</div>
        <div class="li-tip">尝试读取公开的标题、价格与封面；平台拦截或需要登录时会保留链接，供下方手动补全</div>
      </div>
      <template v-if="sub === 'item'">
        <div class="field"><label>名称</label><input v-model="form.name" placeholder="物品名" /></div>
        <div class="field"><label>数量</label><input type="number" v-model.number="form.count" /></div>
        <div class="field"><label>描述</label><textarea v-model="form.description" placeholder="备注"></textarea></div>
        <div class="field"><label>标签（空格或逗号分隔）</label><input v-model="form.tags" placeholder="如：纪念 礼物" /></div>
        <div class="asset-form-row">
          <div class="field"><label>价格（可选）</label><input type="number" inputmode="decimal" min="0" step="0.01" v-model="form.price" placeholder="如 3599" /></div>
          <div class="field"><label>购买日期（可选）</label><input type="date" v-model="form.purchaseDate" /></div>
        </div>
        <label class="asset-retire-toggle"><input type="checkbox" v-model="form.retired" /><span>已退役 / 不再使用（卡片置灰并标记）</span></label>
        <div class="field">
          <label>封面（可选，留空自动配图）</label>
          <GlassUploader label="点击或拖拽设置封面（支持图片）" @file="onCoverFile" />
          <div v-if="form.cover" style="margin-top:8px;position:relative">
            <div style="height:96px;border-radius:12px;background-size:cover;background-position:center" :style="{ backgroundImage: 'url(' + form.cover + ')' }"></div>
            <button class="chip" style="margin-top:6px" @click="form.cover = ''">恢复自动配图</button>
          </div>
          <div v-else class="bk-auto-preview"><ItemArt :name="form.name" :tags="form.tags" /></div>
        </div>
      </template>
      <template v-else>
        <div class="field"><label>标题</label><input v-model="form.name" placeholder="收藏标题" /></div>
        <div class="field"><label>上传文件（图片 / 音频 / 视频 / PDF / 文档，≤6MB，自动提取封面）</label>
          <GlassUploader label="点击或拖拽上传文件" @file="onCollectionFile" />
          <div v-if="coverBusy" class="muted" style="font-size:12px;margin-top:6px">封面提取中…</div>
          <div v-if="form.fileMeta" class="muted" style="font-size:12px;margin-top:6px"><Icon :name="mimeIcon(form.fileMeta.mime)" :size="12" /> {{ form.fileMeta.name }} · {{ fmtSize(form.fileMeta.size) }}</div>
        </div>
        <div class="field">
          <label>或填写链接</label>
          <input v-model="form.url" placeholder="https://…" @blur="onUrlBlur(form)" @paste="onUrlPaste(form, $event)" />
          <div v-if="linkBusyTarget === form" class="muted" style="font-size:12px;margin-top:6px">封面获取中…</div>
        </div>
        <div class="field"><label>描述</label><textarea v-model="form.description" placeholder="备注"></textarea></div>
        <div class="field"><label>标签（空格或逗号分隔）</label><input v-model="form.tags" placeholder="如：纪念 灵感" /></div>
        <div class="asset-form-row">
          <div class="field"><label>价格（可选）</label><input type="number" inputmode="decimal" min="0" step="0.01" v-model="form.price" placeholder="如 1200" /></div>
          <div class="field"><label>购买日期（可选）</label><input type="date" v-model="form.purchaseDate" /></div>
        </div>
        <label class="asset-retire-toggle"><input type="checkbox" v-model="form.retired" /><span>已退役 / 不再使用（卡片置灰并标记）</span></label>
        <div class="field">
          <label>封面（无法自动提取时可手动上传，留空自动配图）</label>
          <GlassUploader label="点击或拖拽设置封面（支持图片）" @file="onCoverFile" />
          <div v-if="form.cover" style="margin-top:8px">
            <div style="height:96px;border-radius:12px;background-size:cover;background-position:center" :style="{ backgroundImage: 'url(' + form.cover + ')' }"></div>
            <button class="chip" style="margin-top:6px" @click="form.cover = ''">恢复自动配图</button>
          </div>
          <div v-else class="bk-auto-preview"><ItemArt :name="form.name" :tags="form.tags" :url="form.url" /></div>
        </div>
      </template>
      <button class="btn" style="width:100%" @click="submit"><Icon name="plus" :size="16" /> 保存</button>
    </Modal>

    <!-- 二次编辑 -->
    <Modal :title="editKind === 'item' ? '编辑物品' : '编辑收藏'" :show="showEdit" @close="showEdit = false">
      <div class="field"><label>名称</label><input v-model="editData.name" /></div>
      <div v-if="editKind === 'item'" class="field"><label>数量</label><input type="number" v-model.number="editData.count" /></div>
      <div v-else class="field">
        <label>链接（可选）</label>
        <input v-model="editData.url" placeholder="https://…" @blur="onUrlBlur(editData)" @paste="onUrlPaste(editData, $event)" />
        <div v-if="linkBusyTarget === editData" class="muted" style="font-size:12px;margin-top:6px">封面获取中…</div>
      </div>
      <div class="field"><label>描述</label><textarea v-model="editData.description" placeholder="备注" style="min-height:50px"></textarea></div>
      <div v-if="editKind === 'item'" class="field"><label>来源链接（可选）</label><input v-model="editData.sourceUrl" placeholder="https://…" /></div>
      <div class="field"><label>标签（空格或逗号分隔）</label><input v-model="editData.tags" placeholder="如：纪念 礼物" /></div>
      <div class="asset-form-row">
        <div class="field"><label>价格（可选）</label><input type="number" inputmode="decimal" min="0" step="0.01" v-model="editData.price" placeholder="如 3599" /></div>
        <div class="field"><label>购买日期（可选）</label><input type="date" v-model="editData.purchaseDate" /></div>
      </div>
      <label class="asset-retire-toggle"><input type="checkbox" v-model="editData.retired" /><span>已退役 / 不再使用（卡片置灰并标记）</span></label>
      <div class="field">
        <label>封面（点击替换，也可使用自动配图）</label>
        <GlassUploader label="点击或拖拽设置封面（支持图片）" @file="pickEditCover" />
        <div v-if="editData.cover" style="margin-top:8px">
          <div style="height:96px;border-radius:12px;background-size:cover;background-position:center" :style="{ backgroundImage: 'url(' + editData.cover + ')' }"></div>
          <button class="chip" style="margin-top:6px" @click="editData.cover = ''">恢复自动配图</button>
        </div>
        <div v-else class="bk-auto-preview"><ItemArt :name="editData.name" :tags="editData.tags" :url="editData.url" /></div>
      </div>
      <div v-if="editData && editData.id" class="rel-block">
        <div class="rel-block-head">
          <span>关联内容（{{ relatedForEdit.length }}）</span>
          <button class="chip" @click="openRel(editKind === 'item' ? 'item' : 'collection', editData.id)"><Icon name="link" :size="14" /> 管理关联</button>
        </div>
        <EntityRelationsPanel :type="editKind === 'item' ? 'item' : 'collection'" :id="editData.id" />
        <div v-if="!relatedForEdit.length" class="muted" style="font-size:12px">尚未关联任何实体，点击「管理关联」建立双向关联。</div>
      </div>
      <button class="btn" style="width:100%" @click="saveEdit"><Icon name="edit" :size="16" /> 保存修改</button>
    </Modal>

    <EntitySearchDialog :source-type="relType" :source-id="relId" :show="relShow" @close="relShow = false" />

    <CategoryManager :show="tagMgrOpen" title="管理标签" :tabs="[{ key: 'backpack', label: '标签' }]"
      hint="新增的标签会显示在筛选栏；重命名或删除会同步更新物品与收藏上的标签。"
      @close="tagMgrOpen = false" />
  </div>
</template>

<style scoped>
.ghost-btn { color: var(--eo-ink-soft); padding: 6px; }
/* v3.1.2：链接导入 */
.li-open-btn { display: inline-flex; align-items: center; gap: 5px; padding: 8px 12px; border-radius: 999px; font-size: 13px; white-space: nowrap; }
.li-box {
  border: 1px dashed var(--eo-glass-border, rgba(120, 130, 150, .35)); border-radius: 14px;
  padding: 11px 12px; margin-bottom: 14px; background: var(--eo-chip, rgba(120, 130, 150, .08));
}
.li-box-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 8px; }
.li-box-title { display: inline-flex; align-items: center; gap: 5px; font-size: 12.5px; font-weight: 700; color: var(--eo-ink, inherit); }
.li-plat { font-size: 11px; line-height: 1; padding: 4px 8px; border-radius: 999px; background: var(--eo-surface, #fff); color: var(--eo-ink-soft); border: 1px solid var(--eo-glass-border, rgba(120, 130, 150, .25)); white-space: nowrap; }
.li-row { display: flex; align-items: center; gap: 8px; }
.li-input {
  flex: 1; min-width: 0; height: 38px; border-radius: 10px; padding: 0 11px; font-size: 13px;
  border: 1px solid var(--eo-glass-border, rgba(120, 130, 150, .3)); background: var(--eo-surface, #fff); color: var(--eo-ink, inherit);
  outline: none;
}
.li-input:focus { border-color: var(--eo-accent, #3E5F8A); }
.li-parse { flex: none; height: 38px; padding: 0 14px; border-radius: 10px; font-size: 13px; font-weight: 650; white-space: nowrap; }
.li-parse:disabled { opacity: .6; cursor: wait; }
.li-msg { margin-top: 7px; font-size: 12px; line-height: 1.45; color: var(--eo-ink-soft); word-break: break-word; }
.li-msg.warn { color: #B7791F; }
.li-tip { margin-top: 6px; font-size: 11px; line-height: 1.45; color: var(--eo-ink-soft); opacity: .82; }
/* v3.1.1：背包卡片重做 —— 插画/封面比例协调，信息层级清晰，自动配图无空白占位 */
/* v3.1.2：参考图风格横向彩色圆角资产卡片（物品/收藏统一） */
.bk-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)); gap: 12px; }
.bk-list { display: flex; flex-direction: column; gap: 10px; }
.bk-more { display: flex; justify-content: center; margin: 18px 0 6px; }
.asset-form-row { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 10px; }
.asset-retire-toggle { display: flex; align-items: center; gap: 8px; margin: 2px 0 12px; font-size: 13px; color: var(--eo-ink-soft); cursor: pointer; user-select: none; }
.asset-retire-toggle input { width: 16px; height: 16px; accent-color: var(--eo-accent, #3E5F8A); flex: none; }
.bk-auto-preview { margin-top: 8px; width: 132px; aspect-ratio: 4 / 3; border-radius: 12px; overflow: hidden; }
@media (max-width: 420px) { .asset-form-row { grid-template-columns: 1fr; gap: 0; } }
.bk-cat-row { margin: 2px 0 12px; }
.bk-cat-chip { cursor: grab; }
.rel-block { border-top: 1px dashed var(--eo-glass-border); margin-top: 12px; padding-top: 12px; }
.rel-block-head { display: flex; align-items: center; justify-content: space-between; font-weight: 700; font-size: 13px; margin-bottom: 8px; }
.rel-chips { display: flex; flex-wrap: wrap; gap: 6px; }
.rel-chip { display: inline-flex; align-items: center; gap: 5px; padding: 5px 9px; border-radius: 999px; font-size: 12px; font-weight: 600; background: var(--eo-chip); color: var(--eo-ink); }
.rel-chip.dir-in { background: rgba(44, 44, 44, .16); }
.rel-dir { font-size: 10px; opacity: .7; }
</style>
