// ===== AI 中枢（OpenAI 兼容云端调用 + 快捷意图识别 + Tool Calling） =====
// Web 端仅支持云端模型（无法运行本地大模型），UI 中隐藏本地模型选项。
import { addTask, addMemo, addLocation } from './ops.js'

function headers(cfg) {
  const h = { 'Content-Type': 'application/json' }
  if (cfg.apiKey) h.Authorization = 'Bearer ' + cfg.apiKey
  return h
}
function endpoint(cfg) {
  let base = (cfg.baseUrl || '').trim().replace(/\/+$/, '')
  if (!base) base = 'https://api.openai.com/v1'
  return base + '/chat/completions'
}
export async function testConnection(cfg) {
  try {
    const res = await fetch(endpoint(cfg), {
      method: 'POST',
      headers: headers(cfg),
      body: JSON.stringify({ model: cfg.model || 'gpt-3.5-turbo', messages: [{ role: 'user', content: 'ping' }], max_tokens: 5 })
    })
    if (res.status === 401 || res.status === 403) return { ok: false, error: '密钥无效（401/403）' }
    if (res.status === 404) return { ok: false, error: '模型或地址不存在（404）' }
    if (res.status === 429) return { ok: false, error: '请求过于频繁（429）' }
    if (!res.ok) return { ok: false, error: 'HTTP ' + res.status }
    return { ok: true }
  } catch (e) { return { ok: false, error: e.message || '网络错误' } }
}
export async function chat(config, messages, opts) {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), (opts && opts.timeout) || 60000)
  try {
    const res = await fetch(endpoint(config), {
      method: 'POST',
      headers: headers(config),
      signal: ctrl.signal,
      body: JSON.stringify({ model: config.model || 'gpt-3.5-turbo', messages, stream: false })
    })
    if (!res.ok) {
      const t = await res.text().catch(() => '')
      return { ok: false, error: 'HTTP ' + res.status + ' ' + t.slice(0, 120), text: '' }
    }
    const json = await res.json()
    const text = (json.choices && json.choices[0] && json.choices[0].message && json.choices[0].message.content) || ''
    return { ok: true, error: '', text }
  } catch (e) {
    return { ok: false, error: e.name === 'AbortError' ? '请求超时' : (e.message || '网络错误'), text: '' }
  } finally { clearTimeout(timer) }
}

// 流式对话：SSE / ReadableStream 逐字输出。onFirst 在首 token 到达时触发（用于切换 Typing 指示）。
export async function chatStream(config, messages, handlers) {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), (handlers && handlers.timeout) || 60000)
  let first = true
  try {
    const res = await fetch(endpoint(config), {
      method: 'POST',
      headers: headers(config),
      signal: ctrl.signal,
      body: JSON.stringify({ model: config.model || 'gpt-3.5-turbo', messages, stream: true })
    })
    if (!res.ok) {
      const t = await res.text().catch(() => '')
      return { ok: false, error: 'HTTP ' + res.status + ' ' + t.slice(0, 120), text: '' }
    }
    if (!res.body) return { ok: false, error: '当前浏览器不支持流式响应', text: '' }
    const reader = res.body.getReader()
    const decoder = new TextDecoder()
    let buf = ''
    let full = ''
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      buf += decoder.decode(value, { stream: true })
      const lines = buf.split('\n')
      buf = lines.pop() || ''
      for (const line of lines) {
        const s = line.trim()
        if (!s.startsWith('data:')) continue
        const payload = s.slice(5).trim()
        if (payload === '[DONE]') continue
        try {
          const j = JSON.parse(payload)
          const delta = (j.choices && j.choices[0] && j.choices[0].delta && j.choices[0].delta.content) || ''
          if (delta) {
            full += delta
            if (first) { first = false; if (handlers && handlers.onFirst) handlers.onFirst() }
            if (handlers && handlers.onToken) handlers.onToken(delta)
          }
        } catch (e) { /* 忽略非 JSON 心跳行 */ }
      }
    }
    return { ok: true, error: '', text: full }
  } catch (e) {
    return { ok: false, error: e.name === 'AbortError' ? '请求超时' : (e.message || '网络错误'), text: '' }
  } finally { clearTimeout(timer) }
}

// 快捷中枢：识别用户一句话意图，返回严格 JSON（只做字段清洗，真实大模型调用）
export async function decodeQuickIntent(config, text) {
  const today = new Date()
  const weekday = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'][today.getDay()]
  const dateLine = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')} ${weekday}`
  const sys = `你是地球Online的快捷指令解析器。当前日期：${dateLine}。只回一行严格 JSON，不要解释。
格式：{"action":"task|memo|location|none","payload":{"title":...,"note":...,"category":"main|side|todo","name":...,"lat":...,"lng":...,"date":...}}。
若只是聊天或无明确动作，返回 {"action":"none","payload":{}}。`
  const r = await chat(config, [
    { role: 'system', content: sys },
    { role: 'user', content: text }
  ], { timeout: 15000 })
  if (!r.ok) return { ok: false, error: r.error, intent: null }
  // 提取首个 JSON 对象
  const m = r.text.match(/\{[\s\S]*\}/)
  if (!m) return { ok: true, intent: { action: 'none', payload: {} }, raw: r.text }
  try {
    const intent = JSON.parse(m[0])
    return { ok: true, intent, raw: r.text }
  } catch (e) { return { ok: true, intent: { action: 'none', payload: {} }, raw: r.text } }
}

// v3.1.1：对话与快捷中枢合并 —— 单一请求内由模型自行判断「普通对话」或「执行动作」
export function smartSystemPrompt() {
  const today = new Date()
  const weekday = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'][today.getDay()]
  const dateLine = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')} ${weekday}`
  return `你是地球Online的 AI 助手。当前日期：${dateLine}。
你可以直接和用户聊天，也可以帮用户记录生活数据。
当用户明确想「创建/记录/保存/添加/提醒/记一笔」某条内容、并且能落到以下动作之一时，只输出一行动作标签，不要输出其它文字：
<ACTION>{"action":"task|memo|item|location|ledger|collection|collection_update","payload":{...}}</ACTION>
字段说明：
- task: {"title":"任务标题","note":"备注","category":"main|side|todo","dueDate":"YYYY-MM-DD"}
- memo: {"title":"笔记标题","markdown":"正文"}
- item: {"name":"物品名","count":1,"description":"描述","category":"分类"}
- location: {"name":"地点名","lat":0,"lng":0,"note":"备注","date":"YYYY-MM-DD"}
- ledger: {"type":"income|expense","amount":0,"category":"分类","note":"备注","date":"YYYY-MM-DD"}
- collection（加入书库/媒体库）: {"title":"书名或片名","kind":"图书|电影|电视剧|动漫|音乐|游戏","status":"想读|在读|已读|想看|在看|看过|搁置|弃剧","creator":"作者或导演","year":"2020","rating":9,"genres":["科幻"],"lists":["片单"],"cover":"封面URL","url":"来源链接"}
- collection_update（更新已有收藏）: {"title":"名称（模糊匹配）或 id":"","status":"已读/看过/在看","progress":100,"rating":9,"favorite":true,"lists":["片单"]}
如果用户只是普通提问、聊天、询问建议，或信息不足无法明确创建，请直接用自然语言正常回答，不要输出 <ACTION> 标签。`
}

// 解析模型返回的动作标签（兼容纯 JSON 包裹）
export function parseSmartAction(raw) {
  const s = String(raw || '')
  const m = s.match(/<ACTION>\s*([\s\S]*?)\s*<\/ACTION>/i)
  if (!m) return null
  try {
    const intent = JSON.parse(m[1])
    if (!intent || !intent.action || intent.action === 'none') return null
    return intent
  } catch (e) { return null }
}

// 将意图落到数据（Tool Calling）
export function applyIntent(state, intent) {
  if (!intent || !intent.action) return { ok: false, error: '无动作' }
  const p = intent.payload || {}
  if (intent.action === 'task') {
    const r = addTask(state, { title: p.title || p.note || '新任务', note: p.note || '', category: p.category || 'side' })
    return r.ok ? { ok: true, kind: 'task', label: '已创建任务' } : { ok: false, error: r.error }
  }
  if (intent.action === 'memo') {
    const r = addMemo(state, { title: p.title || '快捷笔记', markdown: p.note || p.title || '' })
    return r.ok ? { ok: true, kind: 'memo', label: '已保存笔记' } : { ok: false, error: r.error }
  }
  if (intent.action === 'location') {
    const r = addLocation(state, { name: p.name || p.title || '新足迹', lat: p.lat, lng: p.lng, note: p.note || '' })
    return r.ok ? { ok: true, kind: 'location', label: '已添加足迹' } : { ok: false, error: r.error }
  }
  return { ok: false, error: '未识别为可执行动作' }
}
