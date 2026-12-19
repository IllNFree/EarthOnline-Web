<script setup>
// 记账模块：收支记录 / 分类 / 月度概览（含分类环形图）
import { ref, computed, onMounted, onUnmounted, nextTick } from 'vue'
import { useRoute } from 'vue-router'
import { useAppStore } from '../stores/app.js'
import { useDialogStore } from '../stores/dialog.js'
import { todayStr, parseTagsInput, LEDGER_EXPENSE_PRESET, LEDGER_INCOME_PRESET, LEDGER_BOOK_COLORS } from '../lib/model.js'
import { ensureLedgerBooks } from '../lib/ops.js'
import { MACARON_PALETTE } from '../lib/palette.js'
import Icon from '../components/Icon.vue'
import PageHeader from '../components/PageHeader.vue'
import EmptyState from '../components/EmptyState.vue'
import Modal from '../components/GlassBottomSheet.vue'
import EntitySearchDialog from '../components/EntitySearchDialog.vue'
import EntityRelationsPanel from '../components/EntityRelationsPanel.vue'
import { BI_LINK_TYPES } from '../lib/bilink.js'

const store = useAppStore()
const dialog = useDialogStore()
const route = useRoute()
const showAdd = ref(false)
const form = ref({ type: 'expense', amount: '', category: '', tags: '', note: '', date: '', subtype: '', reimburseStatus: '', reimburseOf: '', bookId: '' })
// 批3：待报销支出（供报销收入勾销选择，按表单所选账本 / 当前账本过滤）
const pendingExpenses = computed(() => {
  const lg = store.data.ledger || {}
  const cur = form.value.bookId || currentBookId.value
  return (lg.records || []).filter((r) => r.type === 'expense' && r.reimburseStatus === 'pending' && (r.bookId || 'default') === cur)
})
const FLOW_SUBTYPES = ['转账', '充值', '借入', '借出', '还款', '收款']
// v3.1.0：账本记录按标签聚合；旧档无 tags 时回退 category
const recTags = (r) => (Array.isArray(r && r.tags) && r.tags.length) ? r.tags : (r && r.category ? [r.category] : [])
const editingId = ref('')
const amountInput = ref(null)
// 主页速览「记一笔」直达：自动弹开记账窗口并聚焦金额输入框
onMounted(() => {
  // 右下角全局 FAB：在本页注册「记一笔」
  store.setQuickAdd(() => openAdd())
  if (route.query.add) {
    openAdd()
    nextTick(() => amountInput.value && amountInput.value.focus())
  }
})
onUnmounted(() => store.setQuickAdd(null))

const monthBase = ref(new Date())
const p2 = (n) => String(n).padStart(2, '0')
const monthKey = computed(() => monthBase.value.getFullYear() + '-' + p2(monthBase.value.getMonth() + 1))
const monthTitle = computed(() => monthBase.value.getFullYear() + ' 年 ' + (monthBase.value.getMonth() + 1) + ' 月')
const selectedDate = ref(todayStr())
function shiftMonth(n) {
  const d = new Date(monthBase.value); d.setMonth(d.getMonth() + n); monthBase.value = d
  if (!selectedDate.value.startsWith(monthKey.value)) selectedDate.value = monthKey.value + '-01'
}

/* ---------------- 视图切换：明细 / 统计 / 日历 ---------------- */
const viewMode = ref('detail')
/* ---------------- v3.2.0 多账本（记录按 bookId 归属，分类全局共享） ---------------- */
const DEFAULT_BOOK = { id: 'default', name: '日常账本', color: '#3E5F8A' }
const books = computed(() => {
  const lg = store.data.ledger || {}
  const list = Array.isArray(lg.books) ? lg.books.filter((b) => b && b.id) : []
  return list.length ? list : [DEFAULT_BOOK]
})
const currentBookId = computed(() => {
  const lg = store.data.ledger || {}
  return books.value.some((b) => b.id === lg.currentBookId) ? lg.currentBookId : books.value[0].id
})
const currentBook = computed(() => books.value.find((b) => b.id === currentBookId.value) || books.value[0])
const bookRecords = computed(() => {
  const cur = currentBookId.value
  return ((store.data.ledger && store.data.ledger.records) || []).filter((r) => (r.bookId || 'default') === cur)
})
const bookMgr = ref(false)
const bookNew = ref('')
const bookEditId = ref('')
const bookEditName = ref('')
const bookCount = (id) => ((store.data.ledger && store.data.ledger.records) || []).filter((r) => (r.bookId || 'default') === id).length
const bookName = (id) => { const b = books.value.find((x) => x.id === (id || 'default')); return b ? b.name : '' }
function openBookMgr() { bookNew.value = ''; bookEditId.value = ''; bookEditName.value = ''; bookMgr.value = true }
function switchBook(id) {
  if (id === currentBookId.value) return
  const r = store.setCurrentLedgerBook(id)
  if (r && r.ok) { const b = books.value.find((x) => x.id === id); if (b) store.showToast('已切换到账本「' + b.name + '」') }
}
function addBook() {
  const name = String(bookNew.value || '').trim()
  if (!name) return
  const r = store.addLedgerBook({ name })
  if (!r.ok) return store.showToast(r.error)
  store.setCurrentLedgerBook(r.book.id)
  bookNew.value = ''
  store.showToast('已创建账本「' + r.book.name + '」')
}
function startRenameBook(b) { bookEditId.value = b.id; bookEditName.value = b.name }
function commitRenameBook(b) {
  if (bookEditId.value !== b.id) return
  const n = String(bookEditName.value || '').trim()
  if (!n || n === b.name) { bookEditId.value = ''; return }
  const r = store.renameLedgerBook(b.id, n)
  if (!r.ok) return store.showToast(r.error)
  bookEditId.value = ''
  store.showToast('已重命名为「' + n + '」')
}
async function removeBook(b) {
  if (b.id === 'default') { store.showToast('默认账本不可删除'); return }
  const count = bookCount(b.id)
  const ok = await dialog.confirm({
    title: '删除账本',
    message: count ? `账本「${b.name}」下的 ${count} 笔记录将移入默认账本，不会删除数据。` : `确定删除账本「${b.name}」？`,
    danger: true, confirmText: '删除'
  })
  if (!ok) return
  const r = store.deleteLedgerBook(b.id)
  if (!r.ok) return store.showToast(r.error)
  store.showToast(count ? `已删除账本，${count} 笔记录移入「${r.targetName}」` : '已删除账本')
}

/* ---------------- v3.1.0：统计维度（周/月/年/全部/范围） ---------------- */
const statsDim = ref('month')
const statsAnchor = ref(new Date())
const rangeStart = ref('')
const rangeEnd = ref('')
function setStatsDim(d) { statsDim.value = d }
function shiftStatsPeriod(n) { const d = new Date(statsAnchor.value); d.setMonth(d.getMonth() + n); statsAnchor.value = d }
function applyRange() { /* 范围由输入框直接绑定 */ }

const statsLabel = computed(() => {
  const a = statsAnchor.value
  if (statsDim.value === 'week') return `${a.getFullYear()} 年 ${a.getMonth() + 1} 月当周`
  if (statsDim.value === 'month') return `${a.getFullYear()} 年 ${a.getMonth() + 1} 月`
  if (statsDim.value === 'year') return `${a.getFullYear()} 年`
  if (statsDim.value === 'all') return '全部'
  return `${rangeStart.value || '…'} ~ ${rangeEnd.value || '…'}`
})

function periodBounds() {
  const today = new Date()
  const a = statsAnchor.value
  let first, last
  if (statsDim.value === 'week') {
    first = new Date(a.getFullYear(), a.getMonth(), 1)
    first.setDate(first.getDate() - (first.getDay() || 7) + 1)
    last = new Date(first); last.setDate(first.getDate() + 6)
  } else if (statsDim.value === 'month') {
    first = new Date(a.getFullYear(), a.getMonth(), 1)
    last = new Date(a.getFullYear(), a.getMonth() + 1, 0)
  } else if (statsDim.value === 'year') {
    first = new Date(a.getFullYear(), 0, 1)
    last = new Date(a.getFullYear(), 11, 31)
  } else if (statsDim.value === 'all') {
    first = new Date(1970, 0, 1); last = today
  } else {
    first = rangeStart.value ? new Date(rangeStart.value) : today
    last = rangeEnd.value ? new Date(rangeEnd.value) : today
  }
  return { first, last }
}

const statsData = computed(() => {
  const { first, last } = periodBounds()
  const fStr = first.getFullYear() + '-' + p2(first.getMonth() + 1) + '-' + p2(first.getDate())
  const lStr = last.getFullYear() + '-' + p2(last.getMonth() + 1) + '-' + p2(last.getDate())
  const inPeriod = bookRecords.value.filter((r) => r.date >= fStr && r.date <= lStr)
  const transfers = inPeriod.filter((r) => r.type === 'transfer')
  const expense = inPeriod.filter((r) => r.type !== 'income' && r.type !== 'transfer').reduce((s, r) => s + r.amount, 0)
  const income = inPeriod.filter((r) => r.type === 'income').reduce((s, r) => s + r.amount, 0)
  const days = Math.round((last - first) / 86400000) + 1
  const refundExpense = inPeriod.filter((r) => r.type !== 'income' && r.type !== 'transfer' && recTags(r).some((t) => t.includes('退款'))).reduce((s, r) => s + r.amount, 0)
  const refundIncome = inPeriod.filter((r) => r.type === 'income' && recTags(r).some((t) => t.includes('退款'))).reduce((s, r) => s + r.amount, 0)
  const discount = inPeriod.filter((r) => r.type !== 'transfer' && recTags(r).some((t) => t.includes('优惠'))).reduce((s, r) => s + r.amount, 0)
  const fee = inPeriod.filter((r) => r.type !== 'transfer' && recTags(r).some((t) => t.includes('手续费'))).reduce((s, r) => s + r.amount, 0)
  const transferTotal = transfers.reduce((s, r) => s + r.amount, 0)
  // 批3：流转六类（旧档无 subtype 归「转账」）与报销待办/已办
  const flowSum = (s) => transfers.filter((r) => (r.subtype || '转账') === s).reduce((a, r) => a + r.amount, 0)
  const reimbursePending = inPeriod.filter((r) => r.type === 'expense' && r.reimburseStatus === 'pending').reduce((s, r) => s + r.amount, 0)
  const reimburseDone = inPeriod.filter((r) => r.type === 'expense' && r.reimburseStatus === 'done').reduce((s, r) => s + r.amount, 0)
  const reimburseIncome = inPeriod.filter((r) => r.type === 'income' && (r.subtype === '报销' || recTags(r).some((t) => t.includes('报销')))).reduce((s, r) => s + r.amount, 0)
  // 每日桶（月/周按日，年/全部/范围按月）
  const buckets = []
  if (statsDim.value === 'month' || statsDim.value === 'week') {
    const d0 = new Date(first)
    for (let d = new Date(first); d <= last; d.setDate(d.getDate() + 1)) {
      const key = d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate())
      buckets.push({
        label: (d.getMonth() + 1) + '/' + d.getDate(),
        expense: inPeriod.filter((r) => r.date === key && r.type !== 'income' && r.type !== 'transfer').reduce((s, r) => s + r.amount, 0),
        income: inPeriod.filter((r) => r.date === key && r.type === 'income').reduce((s, r) => s + r.amount, 0)
      })
    }
  } else {
    const months = new Set()
    inPeriod.forEach((r) => months.add(r.date.slice(0, 7)))
    Array.from(months).sort().forEach((key) => {
      buckets.push({
        label: key.slice(5).replace('-', '/'),
        expense: inPeriod.filter((r) => r.date.startsWith(key) && r.type !== 'income' && r.type !== 'transfer').reduce((s, r) => s + r.amount, 0),
        income: inPeriod.filter((r) => r.date.startsWith(key) && r.type === 'income').reduce((s, r) => s + r.amount, 0)
      })
    })
  }
  // 汇总表行
  const rows = []
  if (statsDim.value === 'month' || statsDim.value === 'week') {
    buckets.forEach((b) => rows.push({ label: b.label, expense: b.expense, income: b.income, balance: b.income - b.expense }))
  } else {
    buckets.forEach((b) => rows.push({ label: b.label, expense: b.expense, income: b.income, balance: b.income - b.expense }))
  }
  // 分类
  const catSums = (isIncome) => {
    const m = {}
    inPeriod.filter((r) => r.type === (isIncome ? 'income' : 'expense')).forEach((r) => {
      const tags = recTags(r)
      if (!tags.length) return
      tags.forEach((t) => { m[t] = (m[t] || 0) + r.amount / tags.length })
    })
    return Object.entries(m).map(([name, v]) => ({ name, v })).sort((a, b) => b.v - a.v)
  }
  return {
    periodLabel: statsLabel.value, expense, income, balance: income - expense,
    avgExpense: days > 0 ? expense / days : 0, buckets, rows,
    byCatExpense: catSums(false), byCatIncome: catSums(true),
    refundExpense, refundIncome, discount, fee, transferTotal, reimburseIncome,
    flowTransfer: flowSum('转账'), flowTopup: flowSum('充值'), flowBorrowIn: flowSum('借入'),
    flowBorrowOut: flowSum('借出'), flowRepay: flowSum('还款'), flowCollect: flowSum('收款'),
    reimbursePending, reimburseDone
  }
})
const statsBarSeries = ref('expense')
const statsNetSeries = ref('net')
const statsCatAsc = ref(false)
const statsBarMax = computed(() => Math.max(1, ...statsData.value.buckets.map((b) => Math.max(b.expense, b.income))))
// v3.2.0 统计页环形图：支出 / 收入切换，按当前所选周期聚合
const statsCatType = ref('expense')
const statsRingCats = computed(() => {
  const src = statsCatType.value === 'income' ? statsData.value.byCatIncome : statsData.value.byCatExpense
  return src.slice().sort((a, b) => statsCatAsc.value ? a.v - b.v : b.v - a.v)
})
const statsRingTotal = computed(() => statsRingCats.value.reduce((s, c) => s + c.v, 0))
const statsRingSegs = computed(() => {
  const total = statsRingTotal.value || 1
  let acc = 0
  const C = 2 * Math.PI * 42
  return statsRingCats.value.map((c, i) => {
    const frac = c.v / total
    const seg = { color: catColor(i), dasharray: (frac * C) + ' ' + C, dashoffset: -acc * C }
    acc += frac
    return seg
  })
})
const netSeriesValues = computed(() => {
  let acc = 0
  return statsData.value.buckets.map((b) => {
    acc += statsNetSeries.value === 'net' ? b.income - b.expense : statsNetSeries.value === 'assets' ? b.income : b.expense
    return acc
  })
})
const netCurrentValue = computed(() => netSeriesValues.value.length ? netSeriesValues.value[netSeriesValues.value.length - 1] : 0)
const netLinePoints = computed(() => {
  const vs = netSeriesValues.value
  if (!vs.length) return ''
  const maxAbs = Math.max(1, ...vs.map((v) => Math.abs(v)))
  return vs.map((v, i) => {
    const x = vs.length === 1 ? 150 : 10 + (280 * i) / (vs.length - 1)
    const y = 110 - (v / maxAbs) * 90
    return x.toFixed(1) + ',' + y.toFixed(1)
  }).join(' ')
})
function shareStats() {
  const d = statsData.value
  const text = `地球Online 账本统计
周期：${d.periodLabel}
支出 ¥${d.expense.toFixed(2)} / 收入 ¥${d.income.toFixed(2)} / 结余 ¥${d.balance.toFixed(2)}
日均支出 ¥${d.avgExpense.toFixed(2)}`
  if (navigator.share) navigator.share({ text }).catch(() => {})
  else { navigator.clipboard && navigator.clipboard.writeText(text); store.showToast('统计摘要已复制') }
}

const monthRecords = computed(() =>
  bookRecords.value
    .filter((r) => r.date.startsWith(monthKey.value))
    .sort((a, b) => (a.date < b.date ? 1 : -1))
)
const kw = ref('')
const shownRecords = computed(() => {
  const q = kw.value.trim().toLowerCase()
  if (!q) return monthRecords.value
  return monthRecords.value.filter((r) => recTags(r).join(' ').toLowerCase().includes(q) || (r.note || '').toLowerCase().includes(q))
})
const summary = computed(() => {
  let income = 0, expense = 0
  monthRecords.value.forEach((r) => { if (r.type === 'transfer') return; if (r.type === 'income') income += r.amount; else expense += r.amount })
  return { income, expense, balance: income - expense }
})
// v3.2.11 恢复彩色分类色板：从唯一色源 MACARON_PALETTE 派生，环形图 / 图例 / 账单分类胶囊 / 记录标签共用
const PALETTE = [
  MACARON_PALETTE.amber.accent, MACARON_PALETTE.blue.accent, MACARON_PALETTE.pink.accent,
  MACARON_PALETTE.green.accent, MACARON_PALETTE.purple.accent, MACARON_PALETTE.gray.accent,
  MACARON_PALETTE.amber.deep, MACARON_PALETTE.blue.deep, MACARON_PALETTE.pink.deep,
  MACARON_PALETTE.green.deep, MACARON_PALETTE.purple.deep, MACARON_PALETTE.gray.deep
]
function catColor(i) { const n = PALETTE.length; return PALETTE[((Number(i) || 0) % n + n) % n] }
function catColorOf(name) {
  const s = String(name || '')
  let h = 0
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0
  return catColor(h)
}
// 账单列表分类胶囊与记录标签按分类名取色（同一分类全页同色）
const rowColor = (r) => catColorOf((recTags(r)[0] || (r && r.category) || ''))
const moreStats = ref(false)
function tagSelected(name) { return parseTagsInput(form.value.tags).includes(name) }
function toggleFormTag(name) {
  const tags = parseTagsInput(form.value.tags)
  const i = tags.indexOf(name)
  if (i >= 0) tags.splice(i, 1); else tags.push(name)
  form.value.tags = tags.join(' ')
}
// v3.2.0 日历记账：按当前账本聚合每日收支
const calSummary = computed(() => {
  let income = 0, expense = 0
  bookRecords.value.forEach((r) => {
    if (r.type === 'transfer' || !r.date.startsWith(monthKey.value)) return
    if (r.type === 'income') income += r.amount; else expense += r.amount
  })
  return { income, expense, balance: income - expense }
})
const calDays = computed(() => {
  const y = monthBase.value.getFullYear(), m = monthBase.value.getMonth()
  const first = new Date(y, m, 1)
  const lastDay = new Date(y, m + 1, 0).getDate()
  const lead = (first.getDay() + 6) % 7 // 周一为一周第一天
  const byDay = {}
  bookRecords.value.forEach((r) => {
    if (r.type === 'transfer' || !r.date.startsWith(monthKey.value)) return
    const d = Number(r.date.slice(8, 10))
    const b = byDay[d] || (byDay[d] = { income: 0, expense: 0, count: 0 })
    b.count++
    if (r.type === 'income') b.income += r.amount; else b.expense += r.amount
  })
  const cells = []
  for (let i = 0; i < lead; i++) cells.push(null)
  for (let d = 1; d <= lastDay; d++) {
    const date = monthKey.value + '-' + p2(d)
    const b = byDay[d] || { income: 0, expense: 0, count: 0 }
    cells.push({ day: d, date, income: b.income, expense: b.expense, count: b.count, isToday: date === todayStr() })
  }
  while (cells.length % 7 !== 0) cells.push(null)
  return cells
})
const dayRecords = computed(() => {
  const date = selectedDate.value
  return bookRecords.value.filter((r) => r.date === date).sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))
})
const selectedDateLabel = computed(() => {
  const parts = String(selectedDate.value || '').split('-')
  if (parts.length !== 3) return selectedDate.value
  return `${Number(parts[0])} 年 ${Number(parts[1])} 月 ${Number(parts[2])} 日`
})
function pickCalDate(c) { if (c && c.date) selectedDate.value = c.date }
function addOnDate(date) { openAdd(date) }
function fmtCalAmt(n) { return n >= 10000 ? (n / 10000).toFixed(1) + 'w' : n >= 100 ? Math.round(n) + '' : String(Math.round(n * 10) / 10) }
// 近 12 个月收支趋势（柱状图，绿=收入 / 红=支出；按当前账本）
const trend = computed(() => {
  const arr = []
  const now = new Date()
  for (let i = 11; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1)
    const key = d.getFullYear() + '-' + p2(d.getMonth() + 1)
    let inc = 0, exp = 0
    bookRecords.value.forEach((r) => {
      if (r.date.startsWith(key) && r.type !== 'transfer') { if (r.type === 'income') inc += r.amount; else exp += r.amount }
    })
    arr.push({ key, label: (d.getMonth() + 1) + '月', income: inc, expense: exp })
  }
  return arr
})
const trendMax = computed(() => Math.max(1, ...trend.value.map((m) => Math.max(m.income, m.expense))))
const cats = computed(() => {
  if (form.value.type === 'transfer') return []
  return form.value.type === 'income' ? store.data.ledger.incomeCategories : store.data.ledger.expenseCategories
})
// 自定义分类：记一笔弹窗内直接添加
const newCat = ref('')
function addCat() {
  const name = String(newCat.value || '').trim()
  if (!name) return
  if (cats.value.some((c) => c.name === name)) { store.showToast('分类已存在'); return }
  cats.value.push({ name, icon: 'tag' })
  form.value.category = name
  newCat.value = ''
  store.persist()
  store.showToast('已添加分类：' + name)
}

function openAdd(date) {
  ensureCats()
  if (ensureLedgerBooks(store.data)) store.persist()
  editingId.value = ''
  form.value = { type: 'expense', amount: '', category: '', tags: '', note: '', date: typeof date === 'string' ? date : '', subtype: '', reimburseStatus: '', reimburseOf: '', bookId: currentBookId.value }
  showAdd.value = true
}
function setType(t) {
  form.value.type = t
  form.value.subtype = t === 'transfer' ? '转账' : ''
  form.value.reimburseStatus = ''
  form.value.reimburseOf = ''
  if (t === 'transfer') { form.value.category = '转账'; form.value.tags = '' }
  else if (!cats.value.some((c) => c.name === form.value.category)) form.value.category = ''
}
// 编辑已有记录：复用「记一笔」浮层，保存时走 updateLedgerRecord
function editRec(r) {
  editingId.value = r.id
  form.value = { type: r.type, amount: String(r.amount), category: r.category || '', tags: (r.tags || []).join(' '), note: r.note || '', date: r.date || '', subtype: r.subtype || '', reimburseStatus: r.reimburseStatus || '', reimburseOf: r.reimburseOf || '', bookId: r.bookId || 'default' }
  showAdd.value = true
}
function save() {
  const tags = parseTagsInput(form.value.tags)
  const targetBook = form.value.bookId || currentBookId.value
  const payload = {
    ...form.value, tags,
    bookId: targetBook,
    category: tags[0] || form.value.category || (form.value.type === 'transfer' ? '转账' : '其他'),
    amount: Number(form.value.amount),
    subtype: form.value.type === 'transfer' ? (form.value.subtype || '转账') : (form.value.type === 'income' && form.value.reimburseOf ? '报销' : ''),
    reimburseStatus: form.value.type === 'expense' ? form.value.reimburseStatus : '',
    reimburseOf: form.value.type === 'income' ? form.value.reimburseOf : ''
  }
  const r = editingId.value
    ? store.updateLedgerRecord(editingId.value, payload)
    : store.addLedgerRecord(payload)
  if (!r.ok) return store.showToast(r.error)
  // 批3：报销收入自动勾销关联的待报销支出
  if (payload.type === 'income' && payload.reimburseOf) {
    store.updateLedgerRecord(payload.reimburseOf, { reimburseStatus: 'done' })
  }
  // 记录落入其他账本时切到该账本，便于立即看到刚保存的记录
  if (targetBook !== currentBookId.value) store.setCurrentLedgerBook(targetBook)
  store.showToast(editingId.value ? '已保存修改' : '已记账')
  showAdd.value = false
  editingId.value = ''
}
async function del(id) {
  const ok = await dialog.confirm({ title: '删除记录', message: '该记账记录将被删除。', danger: true, confirmText: '删除' })
  if (!ok) return
  store.deleteLedgerRecord(id)
  store.showToast('已删除')
}
// 分类管理：自定义支出 / 收入分类（增删）
const catMgr = ref(false)
const catMgrType = ref('expense')
const catNew = ref('')
// v3.2.9：分类为空时自动补回预设（老存档 / 同步或清空后不再出现空分类列表）
function ensureCats() {
  const lg = store.data.ledger
  if (!Array.isArray(lg.expenseCategories)) lg.expenseCategories = []
  if (!Array.isArray(lg.incomeCategories)) lg.incomeCategories = []
  let changed = false
  if (!lg.expenseCategories.length) { LEDGER_EXPENSE_PRESET.forEach((c) => lg.expenseCategories.push({ ...c })); changed = true }
  if (!lg.incomeCategories.length) { LEDGER_INCOME_PRESET.forEach((c) => lg.incomeCategories.push({ ...c })); changed = true }
  if (changed) store.persist()
  return changed
}
function restorePresetCats() {
  const lg = store.data.ledger
  if (!Array.isArray(lg.expenseCategories)) lg.expenseCategories = []
  if (!Array.isArray(lg.incomeCategories)) lg.incomeCategories = []
  LEDGER_EXPENSE_PRESET.forEach((p) => { if (!lg.expenseCategories.some((c) => c && c.name === p.name)) lg.expenseCategories.push({ ...p }) })
  LEDGER_INCOME_PRESET.forEach((p) => { if (!lg.incomeCategories.some((c) => c && c.name === p.name)) lg.incomeCategories.push({ ...p }) })
  store.persist()
  store.showToast('已恢复预设分类')
}
function openCatMgr() {
  ensureCats()
  catMgr.value = true
}
onMounted(() => { ensureCats(); if (ensureLedgerBooks(store.data)) store.persist() })
function catList() {
  const lg = store.data.ledger
  const list = catMgrType.value === 'income' ? lg.incomeCategories : lg.expenseCategories
  return Array.isArray(list) ? list : []
}
function addCatMgr() {
  const name = String(catNew.value || '').trim()
  if (!name) return
  if (catList().some((c) => c.name === name)) { store.showToast('分类已存在'); return }
  catList().push({ name, icon: 'tag' })
  catNew.value = ''
  store.persist()
  store.showToast('已添加分类：' + name)
}
function delCat(name) {
  const list = catList()
  const idx = list.findIndex((c) => c.name === name)
  if (idx < 0) return
  if (list.length <= 1) { store.showToast('至少保留一个分类'); return }
  list.splice(idx, 1)
  store.persist()
  store.showToast('已删除分类：' + name)
}
// 数据导入 / 导出（按 id 去重合并；v3.2.0 带账本信息）
function exportLedger() {
  const lg = store.data.ledger
  const payload = { app: 'earth-online', kind: 'ledger', exportedAt: new Date().toISOString(), books: lg.books || [], currentBookId: currentBookId.value, records: lg.records }
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = 'ledger-' + new Date().toISOString().slice(0, 10) + '.json'
  a.click()
  URL.revokeObjectURL(a.href)
  store.showToast('已导出 ' + lg.records.length + ' 条账单')
}
// 导入时合并对方账本：同 id 或同名账本不重复创建；返回 { 源账本id -> 本机账本id } 映射
function mergeImportBooks(rawBooks) {
  const lg = store.data.ledger
  if (!Array.isArray(lg.books) || !lg.books.length) lg.books = [{ id: 'default', name: '日常账本', color: '#3E5F8A' }]
  const map = {}
  if (!Array.isArray(rawBooks)) return map
  rawBooks.forEach((raw) => {
    if (!raw || !raw.id || !raw.name) return
    const id = String(raw.id).slice(0, 40), name = String(raw.name).trim().slice(0, 30)
    if (!name) return
    const byId = lg.books.find((b) => b.id === id)
    if (byId) { map[id] = byId.id; return }
    const byName = lg.books.find((b) => b.name === name)
    if (byName) { map[id] = byName.id; return }
    if (lg.books.length >= 12) return
    const idx = lg.books.length
    lg.books.push({ id, name, color: String(raw.color || '').slice(0, 20) || LEDGER_BOOK_COLORS[idx % LEDGER_BOOK_COLORS.length] })
    map[id] = id
  })
  return map
}
function importLedger(e) {
  const f = e.target.files[0]
  if (!f) return
  const isCsv = /\.(csv|txt)$/i.test(f.name)
  const r = new FileReader()
  r.onload = () => {
    try {
      if (isCsv) return importCsvText(String(r.result || ''))
      const data = JSON.parse(r.result)
      const incoming = Array.isArray(data) ? data : (Array.isArray(data.records) ? data.records : null)
      if (!incoming) throw new Error('文件格式不正确（缺少 records 数组）')
      const bookMap = mergeImportBooks(data && Array.isArray(data.books) ? data.books : [])
      const bookIds = new Set((store.data.ledger.books || []).map((b) => b.id))
      const existIds = new Set(store.data.ledger.records.map((x) => x.id))
      const fallbackBook = currentBookId.value
      let added = 0, skipped = 0
      incoming.forEach((raw) => {
        const amount = Number(raw && raw.amount)
        if (!isFinite(amount) || amount <= 0) { skipped++; return }
        const id = String(raw.id || '')
        if (id && existIds.has(id)) { skipped++; return } // 按 id 去重，不覆盖已有记录
        const rawBook = String((raw && raw.bookId) || 'default')
        const mappedBook = bookMap[rawBook] || rawBook
        store.data.ledger.records.push({
          id: id || 'led-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8),
          type: raw.type === 'income' ? 'income' : (raw.type === 'transfer' ? 'transfer' : 'expense'),
          amount: Math.min(99999999, amount),
          category: String(raw.category || '其他'),
          tags: parseTagsInput(raw.tags),
          note: String(raw.note || ''),
          date: /^\d{4}-\d{2}-\d{2}$/.test(raw.date || '') ? raw.date : todayStr(),
          createdAt: String(raw.createdAt || todayStr()),
          subtype: String(raw.subtype || ''),
          reimburseStatus: String(raw.reimburseStatus || ''),
          reimburseOf: String(raw.reimburseOf || ''),
          bookId: bookIds.has(mappedBook) ? mappedBook : fallbackBook
        })
        existIds.add(id)
        added++
      })
      store.persist()
      store.showToast('导入完成：新增 ' + added + ' 条' + (skipped ? '，跳过 ' + skipped + ' 条（重复/无效）' : ''))
    } catch (err) {
      store.showToast('导入失败：' + err.message)
    } finally {
      e.target.value = ''
    }
  }
  r.readAsText(f)
}
/* v3.1.0：CSV 导入（支付宝 / 微信 / 通用格式；UTF-8 / GBK 自动识别） */
function importCsvText(text) {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
  if (!lines.length) return store.showToast('文件为空')
  const isHeader = (l) => !/(\d+\.\d{2}|\d+)/.test(l.replace(/,/g, '.')) && (l.includes('日期') || l.includes('交易时间') || l.includes('收/支') || l.includes('交易分类'))
  const amountRe = /(?:¥|￥)\s*(\d+(?:,\d{3})*(?:\.\d{1,2})?)|(\d+(?:,\d{3})*)\s*元|(\d+\.\d{2})|(\d+)/g
  const dateRe = /(\d{4})[-/](\d{1,2})[-/](\d{1,2})/
  const existKeys = new Set(store.data.ledger.records.map((r) => r.date + '|' + r.amount + '|' + (r.category || '')))
  let added = 0, skipped = 0
  lines.forEach((raw) => {
    if (isHeader(raw)) return
    const flat = raw.replace(/,/g, ' ')
    const am = flat.match(/(?:¥|￥)\s*(\d+(?:,\d{3})*(?:\.\d{1,2})?)|(\d+(?:,\d{3})*)\s*元|(\d+\.\d{2})/)
    if (!am) { skipped++; return }
    const amountStr = (am[1] || am[2] || am[3] || '').replace(/,/g, '')
    const amount = Number(amountStr)
    if (!isFinite(amount) || amount <= 0) { skipped++; return }
    const dm = flat.match(dateRe)
    if (!dm) { skipped++; return }
    const date = dm[1] + '-' + String(dm[2]).padStart(2, '0') + '-' + String(dm[3]).padStart(2, '0')
    const incomeWords = ['退款', '退货', '返还', '收款', '到账', '收入', '转入', '红包', '报销']
    const expenseWords = ['支出', '已支出', '消费', '转出', '付款', '已付款', '支付', '扣款']
    const type = incomeWords.some((w) => flat.includes(w)) ? 'income' : (expenseWords.some((w) => flat.includes(w)) ? 'expense' : null)
    if (!type) { skipped++; return }
    const cells = raw.split(',').map((c) => c.trim().replace(/^"|"$/g, '')).filter(Boolean)
    const category = cells.find((c) => c.length >= 2 && c.length <= 8 && !dateRe.test(c) && !/\d/.test(c)) || guessCat(flat)
    const note = cells.length > 4 ? cells.slice(-3).join(' ').slice(0, 40) : ''
    const key = date + '|' + amount + '|' + category
    if (existKeys.has(key)) { skipped++; return }
    existKeys.add(key)
    store.data.ledger.records.push({
      id: 'led-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8),
      type, amount: Math.min(99999999, amount), category,
      tags: [category], note, date, createdAt: todayStr(),
      bookId: currentBookId.value
    })
    added++
  })
  store.persist()
  store.showToast('CSV 导入完成：新增 ' + added + ' 条' + (skipped ? '，跳过 ' + skipped + ' 条（重复/无效）' : ''))
}
function guessCat(text) {
  if (text.includes('餐') || text.includes('咖啡') || text.includes('外卖')) return '餐饮'
  if (text.includes('地铁') || text.includes('打车') || text.includes('加油')) return '交通'
  if (text.includes('超市') || text.includes('商城')) return '购物'
  if (text.includes('话费') || text.includes('流量')) return '通讯'
  if (text.includes('电影') || text.includes('游戏')) return '娱乐'
  if (text.includes('房租') || text.includes('水电')) return '居住'
  return '其他'
}
/* v3.1.0：CSV 导出（v3.2.0 增加「账本」列） */
function exportCsv() {
  const rows = [['日期', '类型', '金额', '分类', '标签', '备注', '账本']]
  store.data.ledger.records.slice().sort((a, b) => (a.date < b.date ? 1 : -1)).forEach((r) => {
    rows.push([r.date, r.type === 'income' ? 'income' : (r.type === 'transfer' ? 'transfer' : 'expense'), r.amount.toFixed(2), r.category || '其他', (r.tags || []).join(' '), r.note || '', bookName(r.bookId) || '日常账本'])
  })
  const csv = rows.map((cells) => cells.map((c) => /[",\n]/.test(String(c)) ? '"' + String(c).replace(/"/g, '""') + '"' : c).join(',')).join('\n')
  const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = 'ledger-' + new Date().toISOString().slice(0, 10) + '.csv'
  a.click()
  URL.revokeObjectURL(a.href)
  store.showToast('已导出 CSV ' + store.data.ledger.records.length + ' 条')
}
const fmtDay = (d) => d.slice(5).replace('-', ' 月 ') + ' 日'
// 模块三：账目详情 + 关联内容（双向绑定 + 画布语义连线）
const showDetail = ref(false)
const detailRec = ref(null)
function openDetailRec(r) { detailRec.value = r; showDetail.value = true }
const relShow = ref(false)
const relType = ref('ledger')
const relId = ref(null)
function openRel(type, id) { relType.value = type; relId.value = id; relShow.value = true }
const relatedForDetail = computed(() => (detailRec.value ? store.relatedEntitiesFor('ledger', detailRec.value.id) : []))
</script>

<template>
  <div class="page wide">
    <PageHeader title="记账" v-model:query="kw" placeholder="搜索标签 / 备注…"
      :subtitle="monthTitle + ' · ' + currentBook.name">
      <template #actions>
        <select class="led-book-sel" :value="currentBookId" aria-label="切换账本" @change="switchBook($event.target.value)">
          <option v-for="b in books" :key="b.id" :value="b.id">{{ b.name }}</option>
        </select>
        <button class="ghost-btn-soft" @click="openBookMgr"><Icon name="book" :size="16" /> 账本管理</button>
        <button class="ghost-btn-soft" @click="openCatMgr"><Icon name="tag" :size="16" /> 分类管理</button>
        <button class="add-btn" @click="openAdd()"><Icon name="plus" :size="16" /> 记一笔</button>
      </template>
    </PageHeader>

    <!-- 明细 / 统计 / 日历 切换（明细置顶） -->
    <div class="seg led-seg" role="tablist" aria-label="记账视图">
      <button type="button" role="tab" :class="{ 'is-on': viewMode === 'detail' }" :aria-selected="viewMode === 'detail'" @click="viewMode = 'detail'"><Icon name="list" :size="15" /> 明细</button>
      <button type="button" role="tab" :class="{ 'is-on': viewMode === 'stats' }" :aria-selected="viewMode === 'stats'" @click="viewMode = 'stats'"><Icon name="chart" :size="15" /> 统计</button>
      <button type="button" role="tab" :class="{ 'is-on': viewMode === 'calendar' }" :aria-selected="viewMode === 'calendar'" @click="viewMode = 'calendar'"><Icon name="calendar" :size="15" /> 日历</button>
    </div>

    <!-- ==================== 明细（默认首屏：月度概览 + 账单明细） ==================== -->
    <template v-if="viewMode === 'detail'">
      <div class="glass card">
        <div class="row between" style="margin-bottom:10px">
          <button class="btn ghost" style="padding:6px 12px" aria-label="上个月" @click="shiftMonth(-1)"><Icon name="chevron-left" :size="16" /></button>
          <span style="font-weight:700">{{ monthTitle }}</span>
          <button class="btn ghost" style="padding:6px 12px" aria-label="下个月" @click="shiftMonth(1)"><Icon name="chevron-right" :size="16" /></button>
        </div>
        <div class="led-summary">
          <div class="led-sum-item"><div class="muted" style="font-size:12px">收入</div><div style="font-weight:800;font-size:18px;color:#7E9A7E">+{{ summary.income.toFixed(2) }}</div></div>
          <div class="led-sum-item"><div class="muted" style="font-size:12px">支出</div><div style="font-weight:800;font-size:18px;color:#A97C72">-{{ summary.expense.toFixed(2) }}</div></div>
          <div class="led-sum-item"><div class="muted" style="font-size:12px">结余</div><div style="font-weight:900;font-size:20px;color:var(--eo-ink)">{{ summary.balance.toFixed(2) }}</div></div>
        </div>
      </div>

      <div class="row between led-sec-head">
        <div class="section-title" style="margin:0">账单明细<span v-if="shownRecords.length" class="muted led-count"> · {{ shownRecords.length }} 笔</span></div>
        <div class="row" style="gap:8px;flex-wrap:wrap">
          <button class="btn ghost" style="padding:7px 12px;font-size:13px" @click="exportLedger"><Icon name="download" :size="14" /> 导出</button>
          <button class="btn ghost" style="padding:7px 12px;font-size:13px" @click="exportCsv"><Icon name="download" :size="14" /> 导出 CSV</button>
          <label class="btn ghost" style="padding:7px 12px;font-size:13px;cursor:pointer"><Icon name="upload" :size="14" /> 导入<input type="file" accept=".json,.csv,.txt,application/json,text/csv" style="display:none" @change="importLedger" /></label>
        </div>
      </div>

      <!-- 账单列表：仅在有记录时渲染容器（否则空玻璃卡会形成一条突兀横线） -->
      <div v-if="shownRecords.length" class="glass card led-list">
        <div v-for="r in shownRecords" :key="r.id" class="led-row">
          <span class="led-cat" :style="'background:' + rowColor(r) + '22' + ';color:' + rowColor(r)">
            <Icon :name="r.type === 'income' ? 'coins' : 'wallet'" :size="20" />
          </span>
          <div style="flex:1;min-width:0">
            <div style="font-weight:600;font-size:14px">
              <span v-for="tag in recTags(r)" :key="tag" class="chip" :style="'margin-right:4px;background:' + catColorOf(tag) + '1F;border-color:' + catColorOf(tag) + '55;color:' + catColorOf(tag)">{{ tag }}</span>
              <span v-if="r.note" class="muted" style="font-weight:400;font-size:12px"> · {{ r.note }}</span>
            </div>
            <div class="muted" style="font-size:12px">{{ fmtDay(r.date) }}</div>
          </div>
          <span class="led-amt" :style="r.type === 'income' ? 'color:#7E9A7E' : r.type === 'transfer' ? 'color:var(--eo-ink-soft)' : 'color:#A97C72'">
            {{ r.type === 'income' ? '+' : r.type === 'transfer' ? '↔' : '-' }}{{ r.amount.toFixed(2) }}
          </span>
          <div class="row" style="gap:2px">
            <button class="ghost-btn" title="编辑" @click.stop="editRec(r)"><Icon name="edit" :size="16" /></button>
            <button class="ghost-btn" title="关联内容" @click.stop="openRel('ledger', r.id)"><Icon name="link" :size="16" /></button>
            <button class="ghost-btn" title="详情" @click.stop="openDetailRec(r)"><Icon name="info" :size="16" /></button>
            <button class="ghost-btn" title="删除" @click.stop="del(r.id)"><Icon name="trash" :size="16" /></button>
          </div>
        </div>
      </div>
      <!-- 空状态：全局统一组件（带 Haze 玻璃卡片框，图标 / 文案 / 按钮居中） -->
      <EmptyState v-else icon="wallet" title="本月还没有账单" subtitle="点右上角「记一笔」，记录第一笔收支">
        <button class="btn" @click="openAdd()"><Icon name="plus" :size="16" /> 记一笔</button>
      </EmptyState>
    </template>

    <!-- ==================== 统计：周期四卡 + 环形统计图 + 近 12 月趋势 + 柱状图 + 更多统计 ==================== -->
    <template v-else-if="viewMode === 'stats'">
      <div class="glass card" style="padding:14px">
        <div class="seg led-seg-sm" role="tablist" aria-label="统计周期">
          <button v-for="d in [['week','周'],['month','月'],['year','年'],['all','全部'],['range','范围']]" :key="d[0]" type="button" :class="{ 'is-on': statsDim === d[0] }" :aria-selected="statsDim === d[0]" @click="setStatsDim(d[0])">{{ d[1] }}</button>
        </div>
        <div v-if="statsDim === 'range'" class="row" style="gap:6px;margin:10px 0">
          <input v-model="rangeStart" type="date" class="field-input" aria-label="开始日期" />
          <span class="muted">至</span>
          <input v-model="rangeEnd" type="date" class="field-input" aria-label="结束日期" />
        </div>
        <div v-else class="row between" style="margin:10px 0">
          <button class="btn ghost" style="padding:6px 12px" aria-label="上一周期" @click="shiftStatsPeriod(-1)"><Icon name="chevron-left" :size="16" /></button>
          <span style="font-weight:700">{{ statsLabel }}</span>
          <button class="btn ghost" style="padding:6px 12px" aria-label="下一周期" @click="shiftStatsPeriod(1)"><Icon name="chevron-right" :size="16" /></button>
        </div>
        <!-- 核心四卡：支出 / 收入 / 结余 + 日均支出 -->
        <div class="stat-grid core">
          <div class="stat-cell core-cell"><div class="muted" style="font-size:11px">支出</div><div style="font-weight:800;font-size:18px;color:#A97C72">-{{ statsData.expense.toFixed(2) }}</div></div>
          <div class="stat-cell core-cell"><div class="muted" style="font-size:11px">收入</div><div style="font-weight:800;font-size:18px;color:#7E9A7E">+{{ statsData.income.toFixed(2) }}</div></div>
          <div class="stat-cell core-cell"><div class="muted" style="font-size:11px">结余</div><div style="font-weight:800;font-size:18px" :style="{ color: statsData.balance < 0 ? '#A97C72' : 'var(--eo-ink)' }">{{ statsData.balance.toFixed(2) }}</div></div>
          <div class="stat-cell core-cell"><div class="muted" style="font-size:11px">日均支出</div><div style="font-weight:800;font-size:18px">{{ statsData.avgExpense.toFixed(2) }}</div></div>
        </div>
      </div>

      <!-- v3.2.0 环形统计图：支出 / 收入分类占比（空心环 + 图例），按当前周期与当前账本聚合 -->
      <div class="glass card" style="padding:14px">
        <div class="row between" style="margin-bottom:10px;flex-wrap:wrap;gap:8px">
          <div class="section-title" style="margin:0">{{ statsCatType === 'income' ? '收入分类占比' : '支出分类占比' }}</div>
          <div class="row" style="gap:8px;flex-wrap:wrap">
            <div class="seg led-seg-sm" role="tablist" aria-label="环形图类型">
              <button type="button" :class="{ 'is-on': statsCatType === 'expense' }" :aria-selected="statsCatType === 'expense'" @click="statsCatType = 'expense'">支出</button>
              <button type="button" :class="{ 'is-on': statsCatType === 'income' }" :aria-selected="statsCatType === 'income'" @click="statsCatType = 'income'">收入</button>
            </div>
            <button class="btn ghost" style="padding:4px 10px;font-size:12px" :disabled="!statsRingCats.length" @click="statsCatAsc = !statsCatAsc">{{ statsCatAsc ? '金额升序' : '金额降序' }}</button>
          </div>
        </div>
        <div v-if="!statsRingCats.length" class="muted" style="font-size:13px;padding:8px 0">{{ statsCatType === 'income' ? '本周期暂无收入' : '本周期暂无支出' }}</div>
        <div v-else class="led-ring-wrap">
          <div class="led-ring">
            <svg width="168" height="168" viewBox="0 0 120 120" class="led-ring-svg" role="img" :aria-label="(statsCatType === 'income' ? '收入' : '支出') + '分类环形统计图，共 ' + statsRingCats.length + ' 类，合计 ' + statsRingTotal.toFixed(2) + ' 元'">
              <circle cx="60" cy="60" r="42" fill="none" stroke="var(--eo-glass-border)" stroke-width="14" />
              <circle v-for="(s, i) in statsRingSegs" :key="i" class="led-ring-seg" cx="60" cy="60" r="42" fill="none"
                :stroke="s.color" stroke-width="14" :stroke-dasharray="s.dasharray" :stroke-dashoffset="s.dashoffset"
                transform="rotate(-90 60 60)">
                <title>{{ statsRingCats[i].name }} ¥{{ statsRingCats[i].v.toFixed(2) }}（{{ Math.round(statsRingCats[i].v / (statsRingTotal || 1) * 100) }}%）</title>
              </circle>
              <text x="60" y="56" text-anchor="middle" font-size="14" font-weight="800" fill="var(--eo-ink)">{{ statsRingTotal.toFixed(2) }}</text>
              <text x="60" y="72" text-anchor="middle" font-size="9" fill="var(--eo-ink-soft)">元 · {{ statsRingCats.length }} 类</text>
            </svg>
          </div>
          <div class="led-ring-legend">
            <div v-for="(c, i) in statsRingCats" :key="c.name" class="led-ring-row">
              <span class="led-ring-name"><i class="cat-dot" :style="{ background: catColor(i) }"></i>{{ c.name }}</span>
              <span class="muted">¥{{ c.v.toFixed(2) }} · {{ Math.round(c.v / (statsRingTotal || 1) * 100) }}%</span>
            </div>
          </div>
        </div>
      </div>

      <!-- 近 12 个月收支趋势：纯 CSS 柱状图（绿=收入 / 红=支出） -->
      <div class="glass card" style="padding:14px">
        <div class="section-title" style="margin:0 0 8px">近 12 个月收支趋势</div>
        <div class="trend">
          <div v-for="m in trend" :key="m.key" class="trend-m">
            <div class="trend-bars">
              <span class="trend-bar inc" :style="{ height: Math.max(2, m.income / trendMax * 120) + 'px' }" :title="m.label + ' 收入 ' + m.income.toFixed(0) + ' 元'"></span>
              <span class="trend-bar exp" :style="{ height: Math.max(2, m.expense / trendMax * 120) + 'px' }" :title="m.label + ' 支出 ' + m.expense.toFixed(0) + ' 元'"></span>
            </div>
            <div class="trend-lab">{{ m.label }}</div>
          </div>
        </div>
        <div class="trend-legend"><span><i class="dot inc"></i>收入</span><span><i class="dot exp"></i>支出</span></div>
      </div>

      <!-- 支出统计图（柱状：支出 / 收入 / 结余切换） -->
      <div class="glass card" style="padding:14px">
        <div class="row between" style="margin-bottom:6px">
          <div class="section-title" style="margin:0">支出统计图</div>
          <span class="muted" style="font-size:11px">平均值 ¥{{ statsData.avgExpense.toFixed(2) }} · 点柱子看数值</span>
        </div>
        <div class="stat-trend">
          <div v-for="b in statsData.buckets" :key="b.label" class="stat-trend-m">
            <span class="stat-bar" :style="{ height: Math.max(2, (statsBarSeries === 'expense' ? b.expense : statsBarSeries === 'income' ? b.income : b.income - b.expense) / statsBarMax * 120) + 'px', background: statsBarSeries === 'income' ? '#7E9A7E' : statsBarSeries === 'balance' ? 'var(--eo-ink-soft)' : '#A97C72' }" :title="b.label + ' ' + (statsBarSeries === 'expense' ? b.expense : statsBarSeries === 'income' ? b.income : b.income - b.expense).toFixed(2)"></span>
            <div class="stat-trend-lab">{{ b.label }}</div>
          </div>
        </div>
        <div class="seg led-seg-sm" style="margin-top:8px" role="tablist" aria-label="柱状图指标">
          <button type="button" :class="{ 'is-on': statsBarSeries === 'expense' }" :aria-selected="statsBarSeries === 'expense'" @click="statsBarSeries = 'expense'">支出</button>
          <button type="button" :class="{ 'is-on': statsBarSeries === 'income' }" :aria-selected="statsBarSeries === 'income'" @click="statsBarSeries = 'income'">收入</button>
          <button type="button" :class="{ 'is-on': statsBarSeries === 'balance' }" :aria-selected="statsBarSeries === 'balance'" @click="statsBarSeries = 'balance'">结余</button>
        </div>
      </div>

      <!-- 更多统计：折叠报销 / 流转 / 退款 / 优惠 / 手续费 / 净资产 / 账单汇总（不删数据功能） -->
      <div class="row" style="justify-content:center;margin:2px 0 2px">
        <button class="btn ghost" style="font-size:12.5px" :aria-expanded="moreStats" @click="moreStats = !moreStats">
          {{ moreStats ? '▴ 收起更多统计' : '▾ 更多统计（报销 / 流转 / 退款 / 手续费 / 净资产）' }}
        </button>
      </div>
      <template v-if="moreStats">
      <!-- 明细补充（退款 / 优惠 / 手续费） -->
      <div class="glass card" style="padding:14px">
        <div class="section-title" style="margin:0 0 10px">退款 / 优惠 / 手续费</div>
        <div class="stat-grid">
          <div class="stat-cell"><div class="muted" style="font-size:11px">退款</div><div style="font-weight:700;font-size:14px">{{ statsData.refundExpense.toFixed(2) }}</div></div>
          <div class="stat-cell"><div class="muted" style="font-size:11px">退款收入</div><div style="font-weight:700;font-size:14px">{{ statsData.refundIncome.toFixed(2) }}</div></div>
          <div class="stat-cell"><div class="muted" style="font-size:11px">优惠</div><div style="font-weight:700;font-size:14px">{{ statsData.discount.toFixed(2) }}</div></div>
          <div class="stat-cell"><div class="muted" style="font-size:11px">手续费</div><div style="font-weight:700;font-size:14px">{{ statsData.fee.toFixed(2) }}</div></div>
        </div>
      </div>
      <!-- 报销统计 -->
      <div class="glass card" style="padding:14px">
        <div class="section-title" style="margin:0 0 10px">报销统计</div>
        <div class="stat-grid">
          <div class="stat-cell"><div class="muted" style="font-size:11px">待报销</div><div style="font-weight:700;font-size:14px">{{ statsData.reimbursePending.toFixed(2) }}</div></div>
          <div class="stat-cell"><div class="muted" style="font-size:11px">已报销</div><div style="font-weight:700;font-size:14px">{{ statsData.reimburseDone.toFixed(2) }}</div></div>
          <div class="stat-cell"><div class="muted" style="font-size:11px">报销入账</div><div style="font-weight:700;font-size:14px">{{ statsData.reimburseIncome.toFixed(2) }}</div></div>
          <div class="stat-cell"><div class="muted" style="font-size:11px">报销收入</div><div style="font-weight:700;font-size:14px">{{ statsData.reimburseIncome.toFixed(2) }}</div></div>
        </div>
      </div>
      <!-- 流转统计 -->
      <div class="glass card" style="padding:14px">
        <div class="section-title" style="margin:0 0 10px">流转统计</div>
        <div class="stat-grid">
          <div class="stat-cell"><div class="muted" style="font-size:11px">还款</div><div style="font-weight:700;font-size:14px">{{ statsData.flowRepay.toFixed(2) }}</div></div>
          <div class="stat-cell"><div class="muted" style="font-size:11px">收款</div><div style="font-weight:700;font-size:14px">{{ statsData.flowCollect.toFixed(2) }}</div></div>
          <div class="stat-cell"><div class="muted" style="font-size:11px">转账</div><div style="font-weight:700;font-size:14px">{{ statsData.flowTransfer.toFixed(2) }}</div></div>
          <div class="stat-cell"><div class="muted" style="font-size:11px">充值</div><div style="font-weight:700;font-size:14px">{{ statsData.flowTopup.toFixed(2) }}</div></div>
          <div class="stat-cell"><div class="muted" style="font-size:11px">借入</div><div style="font-weight:700;font-size:14px">{{ statsData.flowBorrowIn.toFixed(2) }}</div></div>
          <div class="stat-cell"><div class="muted" style="font-size:11px">借出</div><div style="font-weight:700;font-size:14px">{{ statsData.flowBorrowOut.toFixed(2) }}</div></div>
        </div>
      </div>
      <!-- 净资产趋势（折线） -->
      <div class="glass card" style="padding:14px">
        <div class="row between" style="margin-bottom:6px">
          <div class="section-title" style="margin:0">净资产趋势图</div>
          <span class="muted" style="font-size:11px">当前 ¥{{ netCurrentValue.toFixed(2) }}</span>
        </div>
        <svg viewBox="0 0 300 120" style="width:100%;height:120px">
          <polyline :points="netLinePoints" fill="none" :stroke="statsNetSeries === 'net' ? 'var(--eo-primary)' : '#7E9A7E'" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" />
        </svg>
        <div class="seg led-seg-sm" style="margin-top:8px" role="tablist" aria-label="趋势指标">
          <button type="button" :class="{ 'is-on': statsNetSeries === 'net' }" :aria-selected="statsNetSeries === 'net'" @click="statsNetSeries = 'net'">净资产</button>
          <button type="button" :class="{ 'is-on': statsNetSeries === 'assets' }" :aria-selected="statsNetSeries === 'assets'" @click="statsNetSeries = 'assets'">总资产</button>
          <button type="button" :class="{ 'is-on': statsNetSeries === 'debt' }" :aria-selected="statsNetSeries === 'debt'" @click="statsNetSeries = 'debt'">总负债</button>
        </div>
      </div>
      <!-- 账单汇总 -->
      <div class="glass card" style="padding:14px">
        <div class="section-title" style="margin:0 0 10px">账单汇总</div>
        <div class="row" style="font-size:11px;color:var(--eo-ink-soft);padding:4px 0;border-bottom:1px solid var(--eo-glass-border)">
          <span style="flex:1">日期</span><span style="flex:1">支出</span><span style="flex:1">收入</span><span style="flex:1">结余</span>
        </div>
        <div v-for="row in statsData.rows.slice(0, 14)" :key="row.label" class="row" style="font-size:12px;padding:6px 0;border-bottom:1px dashed var(--eo-glass-border)">
          <span style="flex:1">{{ row.label }}</span>
          <span style="flex:1;color:#A97C72">{{ row.expense.toFixed(2) }}</span>
          <span style="flex:1;color:#7E9A7E">{{ row.income.toFixed(2) }}</span>
          <span style="flex:1" :style="{ color: row.balance < 0 ? '#A97C72' : 'var(--eo-ink)' }">{{ row.balance.toFixed(2) }}</span>
        </div>
      </div>
      </template>
      <div class="row" style="justify-content:center;gap:14px;margin-top:4px">
        <button class="btn ghost" style="font-size:12px" @click="shareStats"><Icon name="share" :size="14" /> 分享摘要</button>
        <button class="btn ghost" style="font-size:12px" @click="exportCsv"><Icon name="download" :size="14" /> 导出 CSV</button>
      </div>
    </template>

    <!-- ==================== 日历：月历 + 选中日明细 + 当天记一笔 ==================== -->
    <template v-else>
      <div class="glass card led-cal-card">
        <div class="row between" style="margin-bottom:10px">
          <button class="btn ghost" style="padding:6px 12px" aria-label="上个月" @click="shiftMonth(-1)"><Icon name="chevron-left" :size="16" /></button>
          <span style="font-weight:700">{{ monthTitle }}</span>
          <button class="btn ghost" style="padding:6px 12px" aria-label="下个月" @click="shiftMonth(1)"><Icon name="chevron-right" :size="16" /></button>
        </div>
        <div class="led-cal-sum">
          <span>收入 <b style="color:#7E9A7E">+{{ calSummary.income.toFixed(2) }}</b></span>
          <span>支出 <b style="color:#A97C72">-{{ calSummary.expense.toFixed(2) }}</b></span>
          <span>结余 <b>{{ calSummary.balance.toFixed(2) }}</b></span>
        </div>
        <div class="led-cal-grid" role="grid" :aria-label="monthTitle + ' 日历'">
          <div v-for="w in ['一','二','三','四','五','六','日']" :key="w" class="led-cal-wd">{{ w }}</div>
          <template v-for="(c, idx) in calDays" :key="c ? c.date : 'e' + idx">
            <div v-if="!c" class="led-cal-cell is-empty" aria-hidden="true"></div>
            <button v-else type="button" class="led-cal-cell" :class="{ 'is-today': c.isToday, 'is-sel': selectedDate === c.date, 'has-rec': c.count > 0 }"
              :aria-pressed="selectedDate === c.date" :aria-label="c.date + ' 收入 ' + c.income.toFixed(2) + ' 支出 ' + c.expense.toFixed(2)" @click="pickCalDate(c)">
              <span class="led-cal-d">{{ c.day }}</span>
              <span class="led-cal-amts">
                <span v-if="c.income > 0" class="led-cal-amt inc">+{{ fmtCalAmt(c.income) }}</span>
                <span v-if="c.expense > 0" class="led-cal-amt exp">-{{ fmtCalAmt(c.expense) }}</span>
              </span>
              <i v-if="c.count > 0" class="led-cal-dot" :aria-hidden="true"></i>
            </button>
          </template>
        </div>
      </div>

      <div class="row between led-sec-head">
        <div class="section-title" style="margin:0">{{ selectedDateLabel }}<span class="muted led-count"> · {{ dayRecords.length }} 笔</span></div>
        <button class="btn ghost" style="padding:6px 12px;font-size:13px" @click="addOnDate(selectedDate)"><Icon name="plus" :size="14" /> 记一笔</button>
      </div>
      <div v-if="dayRecords.length" class="glass card led-list">
        <div v-for="r in dayRecords" :key="r.id" class="led-row">
          <span class="led-cat" :style="'background:' + rowColor(r) + '22' + ';color:' + rowColor(r)">
            <Icon :name="r.type === 'income' ? 'coins' : 'wallet'" :size="20" />
          </span>
          <div style="flex:1;min-width:0">
            <div style="font-weight:600;font-size:14px">
              <span v-for="tag in recTags(r)" :key="tag" class="chip" :style="'margin-right:4px;background:' + catColorOf(tag) + '1F;border-color:' + catColorOf(tag) + '55;color:' + catColorOf(tag)">{{ tag }}</span>
              <span v-if="r.note" class="muted" style="font-weight:400;font-size:12px"> · {{ r.note }}</span>
            </div>
            <div class="muted" style="font-size:12px">{{ r.type === 'transfer' ? (r.subtype || '转账') : (r.type === 'income' ? '收入' : '支出') }}</div>
          </div>
          <span class="led-amt" :style="r.type === 'income' ? 'color:#7E9A7E' : r.type === 'transfer' ? 'color:var(--eo-ink-soft)' : 'color:#A97C72'">
            {{ r.type === 'income' ? '+' : r.type === 'transfer' ? '↔' : '-' }}{{ r.amount.toFixed(2) }}
          </span>
          <div class="row" style="gap:2px">
            <button class="ghost-btn" title="编辑" @click.stop="editRec(r)"><Icon name="edit" :size="16" /></button>
            <button class="ghost-btn" title="关联内容" @click.stop="openRel('ledger', r.id)"><Icon name="link" :size="16" /></button>
            <button class="ghost-btn" title="详情" @click.stop="openDetailRec(r)"><Icon name="info" :size="16" /></button>
            <button class="ghost-btn" title="删除" @click.stop="del(r.id)"><Icon name="trash" :size="16" /></button>
          </div>
        </div>
      </div>
      <EmptyState v-else icon="calendar" title="这一天还没有账单" subtitle="点「记一笔」，记录当天的第一笔收支">
        <button class="btn" @click="addOnDate(selectedDate)"><Icon name="plus" :size="16" /> 记一笔</button>
      </EmptyState>
    </template>

    <Modal :title="editingId ? '编辑账目' : '记一笔'" :show="showAdd" @close="showAdd = false; editingId = ''">
      <div class="capsule" style="padding:4px;gap:4px;margin-bottom:12px">
        <button class="btn ghost" :style="form.type === 'expense' ? 'background:var(--eo-primary);color:#fff' : ''" @click="setType('expense')">支出</button>
        <button class="btn ghost" :style="form.type === 'income' ? 'background:var(--eo-primary);color:#fff' : ''" @click="setType('income')">收入</button>
        <button class="btn ghost" :style="form.type === 'transfer' ? 'background:var(--eo-primary);color:#fff' : ''" @click="setType('transfer')">转账</button>
      </div>
      <!-- v3.2.0 多账本：新建默认当前账本，可改选其他账本；编辑时保留原账本 -->
      <div class="field"><label>账本</label>
        <select v-model="form.bookId" class="field-input" style="width:100%" aria-label="选择账本">
          <option v-for="b in books" :key="b.id" :value="b.id">{{ b.name }}</option>
        </select>
      </div>
      <!-- 批3：流转子类型（仅转账） -->
      <div v-if="form.type === 'transfer'" class="field"><label>流转类型</label>
        <div class="row wrap" style="gap:6px">
          <button v-for="s in FLOW_SUBTYPES" :key="s" class="chip" :style="form.subtype === s ? 'background:var(--eo-primary);color:#fff;border-color:transparent' : ''" @click="form.subtype = s">{{ s }}</button>
        </div>
      </div>
      <!-- 批3：支出标记待报销 -->
      <div v-if="form.type === 'expense'" class="field">
        <label class="row" style="gap:8px;cursor:pointer;font-size:13px">
          <input type="checkbox" :checked="form.reimburseStatus === 'pending'" @change="form.reimburseStatus = $event.target.checked ? 'pending' : ''" />
          标记为待报销（可在记报销收入时勾销）
        </label>
      </div>
      <!-- 批3：收入标记报销 + 勾销待报销支出 -->
      <div v-if="form.type === 'income'" class="field">
        <label class="row" style="gap:8px;cursor:pointer;font-size:13px">
          <input type="checkbox" :checked="form.subtype === '报销' || !!form.reimburseOf" @change="form.subtype = $event.target.checked ? '报销' : ''; if (!$event.target.checked) form.reimburseOf = ''" />
          标记为报销收入
        </label>
        <div v-if="(form.subtype === '报销' || !!form.reimburseOf) && pendingExpenses.length" style="margin-top:8px">
          <label style="font-size:12px" class="muted">勾销待报销支出（可选，保存后自动标记已报销）</label>
          <select v-model="form.reimburseOf" class="field-input" style="width:100%;margin-top:4px">
            <option value="">不勾销</option>
            <option v-for="p in pendingExpenses.slice(0, 12)" :key="p.id" :value="p.id">{{ p.date }} · {{ p.category }} · ¥{{ p.amount.toFixed(2) }}</option>
          </select>
        </div>
      </div>
      <div class="field"><label>金额</label><input ref="amountInput" type="number" min="0" step="0.01" v-model="form.amount" placeholder="0.00" /></div>
      <div class="field"><label>标签（空格或逗号分隔）</label>
        <input v-model="form.tags" placeholder="如：餐饮 日常" />
        <div class="row wrap" style="gap:6px;margin-top:8px" role="group" aria-label="选择分类">
          <button v-for="c in cats" :key="c.name" class="led-cat-chip" :class="{ on: tagSelected(c.name) }" :aria-pressed="tagSelected(c.name)" @click="toggleFormTag(c.name)">
            <Icon :name="c.icon || 'tag'" :size="12" /> {{ c.name }}
          </button>
        </div>
      </div>
      <div class="field"><label>日期</label><input type="date" v-model="form.date" /></div>
      <div class="field"><label>备注</label><input v-model="form.note" placeholder="可选" /></div>
      <button class="btn" style="width:100%" @click="save"><Icon name="wallet" :size="16" /> 保存</button>
    </Modal>

    <!-- v3.2.0 账本管理：切换 / 新建 / 重命名 / 删除（默认账本不可删，删除时记录移入默认账本） -->
    <Modal title="账本管理" :show="bookMgr" @close="bookMgr = false">
      <div class="led-books">
        <div v-for="b in books" :key="b.id" class="led-book-row" :class="{ 'is-cur': b.id === currentBookId }">
          <i class="cat-dot" :style="{ background: b.color }"></i>
          <template v-if="bookEditId === b.id">
            <input v-model="bookEditName" class="field-input led-book-input" maxlength="30" aria-label="账本名称" @keyup.enter="commitRenameBook(b)" />
            <button class="btn ghost" style="padding:5px 10px;font-size:12px" @click="commitRenameBook(b)">保存</button>
            <button class="btn ghost" style="padding:5px 10px;font-size:12px" @click="bookEditId = ''">取消</button>
          </template>
          <template v-else>
            <div class="led-book-info">
              <div class="led-book-name">
                {{ b.name }}
                <span v-if="b.id === 'default'" class="led-book-tag">默认</span>
                <span v-if="b.id === currentBookId" class="led-book-tag cur">当前</span>
              </div>
              <div class="muted" style="font-size:12px">{{ bookCount(b.id) }} 笔记录</div>
            </div>
            <div class="row" style="gap:2px">
              <button v-if="b.id !== currentBookId" class="btn ghost" style="padding:5px 10px;font-size:12px" @click="switchBook(b.id)">切换</button>
              <button class="ghost-btn" title="重命名" aria-label="重命名账本" @click="startRenameBook(b)"><Icon name="edit" :size="16" /></button>
              <button v-if="b.id !== 'default'" class="ghost-btn" title="删除账本" aria-label="删除账本" @click="removeBook(b)"><Icon name="trash" :size="16" /></button>
            </div>
          </template>
        </div>
      </div>
      <div class="row" style="gap:6px;margin-top:12px">
        <input v-model="bookNew" class="field-input" style="flex:1" maxlength="30" placeholder="新账本名称…" aria-label="新账本名称" @keyup.enter="addBook" />
        <button class="btn" @click="addBook"><Icon name="plus" :size="14" /> 新建</button>
      </div>
      <div class="muted" style="font-size:12px;margin-top:8px">删除账本时，其中的记录会移入默认账本，不会丢失数据；分类为全部账本共用。</div>
    </Modal>

    <!-- 分类管理 -->
    <Modal title="分类管理" :show="catMgr" @close="catMgr = false">
      <div class="row between" style="gap:8px;margin-bottom:12px;flex-wrap:wrap">
        <div class="capsule" style="display:inline-flex;padding:3px;gap:3px">
          <button class="btn ghost" :style="catMgrType === 'expense' ? 'background:var(--eo-primary);color:#fff;padding:4px 14px' : 'padding:4px 14px'" @click="catMgrType = 'expense'">支出分类</button>
          <button class="btn ghost" :style="catMgrType === 'income' ? 'background:var(--eo-primary);color:#fff;padding:4px 14px' : 'padding:4px 14px'" @click="catMgrType = 'income'">收入分类</button>
        </div>
        <button class="chip" type="button" title="补回缺失的预设分类（不会删除自定义分类）" @click="restorePresetCats"><Icon name="reset" :size="13" /> 恢复预设</button>
      </div>
      <div class="row wrap" style="gap:8px;margin-bottom:12px">
        <span v-for="c in catList()" :key="c.name" class="led-cat-chip static">
          <i class="cat-dot" :style="'background:' + catColorOf(c.name)"></i>{{ c.name }}
          <button class="ghost-btn" style="padding:0 0 0 4px" title="删除分类" @click="delCat(c.name)"><Icon name="x" :size="13" /></button>
        </span>
      </div>
      <div class="row" style="gap:6px">
        <input v-model="catNew" placeholder="新分类名称…" style="flex:1" @keyup.enter="addCatMgr" />
        <button class="btn" @click="addCatMgr"><Icon name="plus" :size="14" /> 添加</button>
      </div>
    </Modal>

    <!-- 模块三：账目详情 + 关联内容（双向绑定 + 画布语义连线） -->
    <Modal title="账单详情" :show="showDetail" @close="showDetail = false">
      <div v-if="detailRec" class="rec-detail">
        <div style="font-weight:800;font-size:16px" :style="{ color: detailRec.type === 'income' ? '#7E9A7E' : '#A97C72' }">
          {{ detailRec.type === 'income' ? '+' : '-' }}{{ detailRec.amount.toFixed(2) }} 元
        </div>
        <div class="muted" style="font-size:12px;margin-top:4px">{{ detailRec.category }}<span v-if="detailRec.note"> · {{ detailRec.note }}</span> · {{ fmtDay(detailRec.date) }} · {{ bookName(detailRec.bookId) || '日常账本' }}</div>
      </div>
      <div v-if="detailRec" class="rel-block">
        <div class="rel-block-head">
          <span>关联内容（{{ relatedForDetail.length }}）</span>
          <button class="chip" @click="openRel('ledger', detailRec.id)"><Icon name="link" :size="14" /> 管理关联</button>
        </div>
        <EntityRelationsPanel type="ledger" :id="detailRec.id" />
        <div v-if="!relatedForDetail.length" class="muted" style="font-size:12px">尚未关联任何实体，点击「管理关联」建立双向关联。</div>
      </div>
    </Modal>

    <EntitySearchDialog :source-type="relType" :source-id="relId" :show="relShow" @close="relShow = false" />
  </div>
</template>

<style scoped>
.ghost-btn { color: var(--eo-ink-soft); padding: 6px; }
/* v3.2.0 账本选择 / 视图切换 */
.led-book-sel { height: 36px; max-width: 150px; padding: 0 26px 0 12px; border-radius: 999px; border: 1px solid var(--eo-glass-border); background: var(--eo-glass); color: var(--eo-ink); font-family: inherit; font-size: 13px; font-weight: 600; cursor: pointer; }
.led-seg { margin-bottom: 12px; }
.led-seg-sm { padding: 3px; gap: 3px; }
.led-seg-sm button { padding: 4px 12px; font-size: 12px; }
.led-sec-head { margin: 14px 0 10px; flex-wrap: wrap; gap: 8px; }
.led-count { font-weight: 500; font-size: 12px; }
/* 环形统计图：空心环 + 图例 */
.led-ring-wrap { display: flex; align-items: center; gap: 20px; flex-wrap: wrap; }
.led-ring { flex: none; display: flex; align-items: center; justify-content: center; }
.led-ring-svg { display: block; flex: none; }
.led-ring-seg { transition: stroke-dasharray .3s ease; }
.led-ring-legend { flex: 1; min-width: 200px; display: grid; grid-template-columns: repeat(auto-fill, minmax(190px, 1fr)); gap: 2px 18px; }
.led-ring-row { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 4px 0; font-size: 13px; border-bottom: 1px dashed var(--eo-glass-border); }
.led-ring-name { display: inline-flex; align-items: center; gap: 7px; min-width: 0; font-weight: 600; }
.led-ring-row .muted { font-variant-numeric: tabular-nums; white-space: nowrap; }
@media (max-width: 640px) {
  .led-ring-wrap { flex-direction: column; align-items: stretch; gap: 12px; }
  .led-ring-legend { grid-template-columns: 1fr; min-width: 0; }
}
/* 近 12 月趋势 */
.led-trend { flex: 1; min-width: 240px; }
.led-trend-cap { font-size: 13px; font-weight: 700; color: var(--eo-ink-soft); margin-bottom: 8px; }
.trend { display: flex; align-items: flex-end; gap: 6px; height: 140px; }
.trend-m { flex: 1; display: flex; flex-direction: column; align-items: center; gap: 6px; min-width: 0; }
.trend-bars { display: flex; align-items: flex-end; gap: 3px; height: 120px; }
.trend-bar { width: 7px; border-radius: 4px 4px 2px 2px; transition: height .3s cubic-bezier(.22,1,.36,1); }
.trend-bar.inc { background: #7E9A7E; }
.trend-bar.exp { background: #A97C72; }
.trend-lab { font-size: 10px; color: var(--eo-ink-soft); }
.trend-legend { display: flex; gap: 14px; justify-content: flex-end; font-size: 11px; color: var(--eo-ink-soft); margin-top: 6px; }
.trend-legend .dot { display: inline-block; width: 8px; height: 8px; border-radius: 3px; margin-right: 4px; vertical-align: middle; }
.trend-legend .dot.inc { background: #7E9A7E; }
.trend-legend .dot.exp { background: #A97C72; }
.led-summary { display: flex; justify-content: center; gap: 30px; text-align: center; padding: 4px 0; }
.led-summary .led-sum-item { min-width: 78px; }
/* v3.2.0 统一中性色分类胶囊：默认中性，仅选中态主题色高亮 */
.led-cat-chip { display: inline-flex; align-items: center; gap: 5px; min-height: 34px; padding: 5px 12px; border-radius: 999px; border: 1px solid var(--eo-glass-border); background: var(--eo-glass); color: var(--eo-ink-soft); font-size: 12px; font-weight: 600; font-family: inherit; cursor: pointer; transition: border-color .16s ease, color .16s ease, background .16s ease, transform .16s ease; }
.led-cat-chip:hover { border-color: var(--eo-primary); color: var(--eo-primary-deep); transform: translateY(-1px); }
.led-cat-chip.on { background: var(--eo-primary); border-color: var(--eo-primary); color: #fff; box-shadow: 0 4px 12px -6px rgba(214,122,66,.7); }
.led-cat-chip.static { cursor: default; }
.led-cat-chip.static:hover { transform: none; border-color: var(--eo-glass-border); color: var(--eo-ink-soft); }
@media (prefers-reduced-motion: reduce) { .led-cat-chip, .led-cat-chip:hover { transition: none; transform: none; } }
/* v3.1.0：统计面板 */
.stat-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; }
.stat-grid.core .core-cell { padding: 12px 12px; border-radius: 14px; background: var(--eo-glass); border: 1px solid var(--eo-glass-border); }
/* v3.2.11：分类胶囊保留彩色（颜色由模板按分类名内联写入），不再强制中性灰 */
.led-list .led-cat { border-radius: 12px; }
.stat-cell { background: var(--eo-chip); border-radius: 12px; padding: 8px 10px; }
.stat-trend { display: flex; align-items: flex-end; gap: 4px; height: 130px; }
.stat-trend-m { flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: flex-end; gap: 4px; min-width: 0; height: 100%; }
.stat-bar { width: 8px; border-radius: 4px 4px 2px 2px; transition: height .3s cubic-bezier(.22,1,.36,1); }
.stat-trend-lab { font-size: 9px; color: var(--eo-ink-soft); }
@media (max-width: 640px) { .stat-grid { grid-template-columns: repeat(2, 1fr); } }
/* 账单列表容器：仅在有记录时出现 */
.led-list { padding: 6px 14px; margin-bottom: 0; }
.rec-detail { background: var(--eo-chip); border-radius: 12px; padding: 10px 12px; margin-bottom: 10px; }
.rel-block { border-top: 1px dashed var(--eo-glass-border); margin-top: 12px; padding-top: 12px; }
.rel-block-head { display: flex; align-items: center; justify-content: space-between; font-weight: 700; font-size: 13px; margin-bottom: 8px; }
.rel-chips { display: flex; flex-wrap: wrap; gap: 6px; }
.rel-chip { display: inline-flex; align-items: center; gap: 5px; padding: 5px 9px; border-radius: 999px; font-size: 12px; font-weight: 600; background: var(--eo-chip); color: var(--eo-ink); }
.rel-chip.dir-in { background: rgba(44, 44, 44, .16); }
.rel-dir { font-size: 10px; opacity: .7; }
/* v3.2.0 日历记账 */
.led-cal-card { padding: 14px; }
.led-cal-sum { display: flex; justify-content: center; flex-wrap: wrap; gap: 8px 22px; font-size: 13px; color: var(--eo-ink-soft); margin-bottom: 12px; }
.led-cal-sum b { font-weight: 800; color: var(--eo-ink); font-variant-numeric: tabular-nums; }
.led-cal-grid { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 5px; }
.led-cal-wd { text-align: center; font-size: 12px; font-weight: 700; color: var(--eo-ink-soft); padding: 2px 0 4px; }
.led-cal-cell { position: relative; display: flex; flex-direction: column; align-items: stretch; gap: 2px; min-height: 66px; padding: 6px 6px 5px; border-radius: 12px; border: 1px solid var(--eo-glass-border); background: var(--eo-glass); color: var(--eo-ink); font-family: inherit; text-align: left; cursor: pointer; transition: border-color .16s ease, background .16s ease, box-shadow .16s ease; }
.led-cal-cell:hover { border-color: var(--eo-primary); }
.led-cal-cell.is-empty { background: transparent; border-color: transparent; cursor: default; pointer-events: none; }
.led-cal-cell.is-today { box-shadow: inset 0 0 0 1px var(--eo-primary); }
.led-cal-cell.is-sel { border-color: var(--eo-primary); background: rgba(44, 44, 44, .07); box-shadow: var(--eo-shadow-soft); }
.led-cal-d { font-size: 13px; font-weight: 700; line-height: 1.1; font-variant-numeric: tabular-nums; }
.led-cal-amts { display: flex; flex-direction: column; gap: 1px; min-width: 0; }
.led-cal-amt { font-size: 10px; font-weight: 600; line-height: 1.25; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; font-variant-numeric: tabular-nums; }
.led-cal-amt.inc { color: #7E9A7E; }
.led-cal-amt.exp { color: #A97C72; }
.led-cal-dot { position: absolute; top: 7px; right: 7px; width: 5px; height: 5px; border-radius: 50%; background: var(--eo-primary); opacity: .7; }
@media (max-width: 640px) {
  .led-cal-grid { gap: 3px; }
  .led-cal-cell { min-height: 58px; padding: 5px 4px; border-radius: 10px; }
  .led-cal-d { font-size: 12px; }
  .led-cal-amt { font-size: 9px; }
}
/* v3.2.0 账本管理 */
.led-books { display: flex; flex-direction: column; gap: 6px; }
.led-book-row { display: flex; align-items: center; gap: 10px; padding: 9px 10px; border-radius: 12px; border: 1px solid var(--eo-glass-border); background: var(--eo-glass); }
.led-book-row.is-cur { border-color: var(--eo-primary); background: rgba(44, 44, 44, .06); }
.led-book-info { flex: 1; min-width: 0; }
.led-book-name { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; font-weight: 700; font-size: 14px; }
.led-book-tag { font-size: 10px; font-weight: 600; padding: 1px 6px; border-radius: 999px; background: var(--eo-chip); color: var(--eo-ink-soft); }
.led-book-tag.cur { background: var(--eo-primary); color: #fff; }
.led-book-input { flex: 1; min-width: 0; }
</style>
