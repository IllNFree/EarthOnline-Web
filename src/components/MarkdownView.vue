<script setup>
// ===== 轻量 Markdown 渲染 + 完整 XSS 防护 =====
// 策略：白名单标签/属性 + URL scheme 校验 + 事件属性全剥离
// 不用 DOMPurify（~30KB 依赖），手写 allowlist 覆盖常见攻击面
import { computed } from 'vue'
import { marked } from 'marked'
import { usePreview } from '../stores/preview.js'
import { useAppStore } from '../stores/app.js'
import { resolveBiLink, BI_LINK_TYPES } from '../lib/bilink.js'

const props = defineProps({
  text: { type: String, default: '' },
  isHtml: { type: Boolean, default: false } // Notes 存的是 contenteditable HTML
})
const { open } = usePreview()
const store = useAppStore()

// ====== XSS 白名单 ======
const ALLOWED_TAGS = new Set([
  'p', 'br', 'hr', 'div', 'span',
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
  'ul', 'ol', 'li',
  'blockquote', 'pre', 'code',
  'strong', 'em', 'b', 'i', 'u', 'del', 's', 'strike',
  'a', 'img',
  'table', 'thead', 'tbody', 'tr', 'th', 'td',
  'figure', 'figcaption'
])
const ALLOWED_ATTRS = {
  a: ['href', 'title'],
  img: ['src', 'alt', 'title', 'width', 'height'],
  td: ['colspan', 'rowspan'],
  th: ['colspan', 'rowspan'],
  code: ['class'],
  span: ['class'],
  div: ['class']
}
const DISALLOWED_TAGS = new Set([
  'script', 'style', 'iframe', 'object', 'embed', 'applet',
  'form', 'input', 'button', 'select', 'textarea',
  'link', 'meta', 'base', 'body', 'html', 'head',
  'svg', 'math', 'video', 'audio', 'source'
])

// URL scheme 校验
const ALLOWED_SCHEMES = ['http:', 'https:', 'mailto:', '/', './', '../', '#']
function isSafeUrl(url) {
  if (!url) return false
  const u = String(url).trim().toLowerCase()
  if (u.startsWith('//')) return true
  if (u.startsWith('data:image/')) return true
  for (const s of ALLOWED_SCHEMES) if (u.startsWith(s)) return true
  return false
}

// 逐标签过滤
function sanitizeTag(rawTag) {
  const nameMatch = rawTag.match(/^<\s*\/?\s*([a-zA-Z][a-zA-Z0-9-]*)/)
  if (!nameMatch) return ''
  const tagName = nameMatch[1].toLowerCase()
  const isClosing = rawTag.startsWith('</')

  if (DISALLOWED_TAGS.has(tagName)) return ''
  if (!ALLOWED_TAGS.has(tagName)) return '' // 非白名单直接剥离
  if (isClosing) return '</' + tagName + '>'

  const allowed = ALLOWED_ATTRS[tagName] || []
  const attrRegex = /\s+([a-zA-Z_:][a-zA-Z0-9_:\-.]*)\s*(?:=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g
  const attrs = []
  let m
  while ((m = attrRegex.exec(rawTag)) !== null) {
    const attrName = m[1].toLowerCase()
    const attrVal = m[2] ?? m[3] ?? m[4] ?? ''
    if (attrName.startsWith('on')) continue          // 事件属性全拒
    if (allowed.length && !allowed.includes(attrName)) continue
    if ((attrName === 'href' || attrName === 'src') && !isSafeUrl(attrVal)) continue
    if (attrVal.includes('javascript:')) continue
    if (attrVal.includes('data:text/html')) continue
    const safeVal = attrVal.replace(/"/g, '&quot;')
    attrs.push(safeVal ? ` ${attrName}="${safeVal}"` : ` ${attrName}`)
  }
  const selfClose = rawTag.endsWith('/>') ? '/' : ''
  return '<' + tagName + attrs.join('') + selfClose + '>'
}

function sanitize(html) {
  let clean = String(html).replace(/<!--[\s\S]*?-->/g, '') // 注释清零
  clean = clean.replace(/<[^>]+>/g, sanitizeTag)
  return clean
}

function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
}
function chipLabel(type, id) {
  const meta = BI_LINK_TYPES[type]
  let title = ''
  try {
    const r = resolveBiLink(store.data, type, id)
    title = (r && r.title) || ''
  } catch (e) { /* ledger 等容器类型解析不到时回退类型名 */ }
  return esc((meta ? meta.label : type) + (title ? ' · ' + title : ''))
}

const html = computed(() => {
  const raw = props.isHtml ? props.text : marked.parse(props.text || '', { breaks: true, gfm: true })
  const clean = sanitize(raw)
  return clean.replace(/@\[([a-zA-Z]+):([^\]\s<>]+)\]/g, (_, type, id) => {
    const t = String(type).toLowerCase()
    if (!BI_LINK_TYPES[t]) return _
    return '<button type="button" class="md-bilink" data-type="' + esc(t) + '" data-id="' + esc(id) + '">@ ' + chipLabel(t, id) + '</button>'
  })
})

function onChipClick(e) {
  const el = e.target && e.target.closest ? e.target.closest('.md-bilink') : null
  if (!el) return
  e.preventDefault(); e.stopPropagation()
  open(el.dataset.type, el.dataset.id)
}
</script>

<template>
  <div class="md" v-html="html" @click="onChipClick"></div>
</template>

<style scoped>
.md { font-size: 14px; line-height: 1.6; color: var(--eo-ink); word-break: break-word; }
.md :deep(p) { margin: 0 0 8px; }
.md :deep(h1), .md :deep(h2), .md :deep(h3) { margin: 10px 0 6px; font-size: 15px; font-weight: 700; }
.md :deep(ul), .md :deep(ol) { margin: 0 0 8px; padding-left: 20px; }
.md :deep(li) { margin: 2px 0; }
.md :deep(code) { background: var(--eo-chip); border-radius: 6px; padding: 1px 6px; font-size: 13px; }
.md :deep(pre) { background: var(--eo-chip); border-radius: 10px; padding: 10px; overflow-x: auto; }
.md :deep(pre code) { background: none; padding: 0; }
.md :deep(a) { color: var(--eo-primary-deep); }
.md :deep(blockquote) { border-left: 3px solid var(--eo-primary-soft); margin: 6px 0; padding: 2px 10px; color: var(--eo-ink-soft); }
.md :deep(strong) { color: var(--eo-primary-deep); }
.md :deep(img) { max-width: 100%; border-radius: 10px; }
.md :deep(.md-bilink) {
  display: inline-flex; align-items: center; gap: 3px; font: inherit; font-size: .92em;
  color: var(--eo-primary-deep); background: var(--eo-chip);
  border: 1px solid var(--eo-glass-border); border-radius: 999px;
  padding: 1px 8px; margin: 0 2px; cursor: pointer; vertical-align: baseline;
  transition: transform .12s ease, background .12s ease;
}
.md :deep(.md-bilink:hover) { transform: translateY(-1px); background: rgba(44,44,44,.12); }
</style>
