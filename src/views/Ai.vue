<script setup>
import { ref, computed, nextTick, watch } from 'vue'
import { useAppStore } from '../stores/app.js'
import { testConnection, chatStream, smartSystemPrompt, parseSmartAction } from '../lib/ai.js'
import { useToolExecutor } from '../services/ToolExecutor.js'
import Icon from '../components/Icon.vue'
import Modal from '../components/GlassBottomSheet.vue'

const store = useAppStore()
const tool = useToolExecutor()
// v3.1.1：快捷模式与对话合并，用户无需切换，由 AI 自行判断对话或执行工具
const input = ref('')
const typing = ref(false)
const showConfig = ref(false)
const cfg = ref({ baseUrl: store.data.aiConfig.baseUrl, apiKey: store.data.aiConfig.apiKey, model: store.data.aiConfig.model })
const testing = ref(false)
const testRes = ref(null)
const scrollRef = ref(null)

const configured = computed(() => store.data.aiConfig.apiKey && store.data.aiConfig.model)
const messages = computed(() => store.aiHistory)

function scrollDown() { nextTick(() => { if (scrollRef.value) scrollRef.value.scrollTop = scrollRef.value.scrollHeight }) }
watch(messages, scrollDown)

function saveConfig() {
  store.setAiConfig({ ...cfg.value })
  store.showToast('已保存 AI 配置')
  showConfig.value = false
}
async function doTest() {
  testing.value = true; testRes.value = ''
  const r = await testConnection({ ...cfg.value })
  testRes.value = r.ok ? { ok: true, msg: '连接成功' } : { ok: false, msg: r.error }
  testing.value = false
}
async function send() {
  const text = input.value.trim()
  if (!text) return
  if (!configured.value) { showConfig.value = true; return }
  input.value = ''
  store.pushAi('user', text)
  typing.value = true
  // 单一请求：普通问答逐字流式显示；若模型判定为创建/记录类意图则返回 <ACTION> 标签并执行
  const history = [
    { role: 'system', content: smartSystemPrompt() },
    ...messages.value.map((m) => ({ role: m.role, content: m.content }))
  ].filter((m) => m.content)
  const id = store.pushAiStreaming('assistant')
  let raw = ''
  let streaming = false
  let buffering = false
  const r = await chatStream(store.data.aiConfig, history, {
    onFirst: () => { typing.value = false; scrollDown() },
    onToken: (d) => {
      raw += d
      if (streaming) { store.appendAiToken(id, d); scrollDown(); return }
      if (buffering) return
      const t = raw.trimStart()
      if (!t) return
      if (t.startsWith('<ACTION>') || (t.startsWith('{') && '"action"'.startsWith(t.slice(1, 9) || '')) || t.startsWith('{')) {
        buffering = true
        return
      }
      streaming = true
      typing.value = false
      store.appendAiToken(id, raw)
      scrollDown()
    }
  })
  typing.value = false
  const msg = store.aiHistory.find((x) => x.id === id)
  if (!r.ok) {
    if (msg && !msg.content) msg.content = '（出错了：' + r.error + '）'
    else if (msg) msg.content += '\n（连接中断：' + r.error + '）'
    store.persistAi()
  } else {
    const fired = !streaming && buffering
    let handled = false
    if (fired || !msg?.content) {
      const intent = parseSmartAction(r.text || raw)
      if (intent) {
        const map = { task: 'create_task', memo: 'create_note', item: 'add_item', location: 'add_location', ledger: 'create_ledger', collection: 'add_collection', collection_update: 'update_collection' }
        const p = intent.payload || {}
        const tr = tool.execute({ tool_name: map[intent.action], parameters: p })
        const label = tr.ok ? tr.message : ('未能执行：' + (tr.error || '请稍后再试'))
        if (msg) msg.content = label
        if (tr.ok) {
          store.showToast(label)
          store.bumpMilestone('toolCall')
        }
        handled = true
      }
    }
    if (!handled && msg && !msg.content) {
      // 标记了动作标签但解析失败，给出兜底回复而不是空白
      msg.content = (r.text || raw || '（没有理解到具体操作，请换个说法再试）').replace(/<\/?ACTION>/gi, '').trim() || '（没有理解到具体操作，请换个说法再试）'
    }
    store.persistAi()
    if (!fired) store.bumpMilestone('aiChat')
  }
  scrollDown()
}

// 模块二：报告生成入口已迁至「数据中心 → 周期报告」，AI 中枢仅保留对话与工具调用。
</script>

<template>
  <div class="page wide" style="padding:0;display:flex;flex-direction:column">
    <div class="row" style="padding:12px 16px 4px;justify-content:flex-end">
      <div class="row" style="gap:6px">
        <button class="chip" @click="showConfig = true"><Icon name="settings" :size="14" /> 配置</button>
      </div>
    </div>

    <div ref="scrollRef" style="flex:1;overflow-y:auto;padding:6px 16px 12px">
      <div v-if="!messages.length" class="muted" style="text-align:center;padding:30px">
        云端 AI 助手（Web 端仅支持云端模型）<br />
        直接提问，或说一句话让我创建任务 / 笔记 / 物品 / 足迹 / 记账
      </div>
      <div v-for="m in messages" :key="m.id" class="row" :style="m.role === 'user' ? 'flex-direction:row-reverse' : ''" style="margin:8px 0">
        <span class="avatar" style="width:34px;height:34px;background:var(--eo-chip);color:var(--eo-primary-deep)">
          <Icon :name="m.role === 'user' ? 'user' : 'sparkles'" :size="18" />
        </span>
        <div class="glass" style="max-width:74%;padding:10px 14px;font-size:14px;white-space:pre-wrap;border-radius:16px">{{ m.content }}</div>
      </div>
      <div v-if="typing" class="row" style="margin:8px 0">
        <span class="avatar" style="width:34px;height:34px;background:var(--eo-chip);color:var(--eo-primary-deep)"><Icon name="sparkles" :size="18" /></span>
        <div class="glass" style="padding:12px 16px;border-radius:16px">
          <span class="typing"><i></i><i></i><i></i></span>
        </div>
      </div>
    </div>

    <div class="capsule" style="margin:0 14px calc(env(safe-area-inset-bottom,0px) + 92px)">
      <input v-model="input" placeholder="问点什么…（也可以让我记一条任务 / 笔记 / 物品 / 记账）" @keyup.enter="send()" />
      <button class="btn" style="padding:8px 14px" @click="send()"><Icon name="send" :size="16" /></button>
    </div>

    <Modal title="AI 模型配置（OpenAI 兼容）" :show="showConfig" @close="showConfig = false">
      <div class="muted" style="font-size:12px;margin-bottom:8px">Web 端无法运行本地离线大模型，仅支持云端 API。</div>
      <div class="field"><label>Base URL</label><input v-model="cfg.baseUrl" placeholder="https://api.openai.com/v1" /></div>
      <div class="field"><label>API Key</label><input v-model="cfg.apiKey" type="password" placeholder="sk-..." /></div>
      <div class="field"><label>模型名</label><input v-model="cfg.model" placeholder="gpt-3.5-turbo" /></div>
      <div class="row" style="gap:8px">
        <button class="btn ghost" @click="doTest" :disabled="testing"><Icon name="bolt" :size="16" /> {{ testing ? '测试中' : '测试连接' }}</button>
        <button class="btn" @click="saveConfig"><Icon name="checklist" :size="16" /> 保存</button>
      </div>
      <div v-if="testRes" class="row" style="gap:6px;margin-top:8px;justify-content:center;color:var(--eo-ink-soft)">
        <Icon :name="testRes.ok ? 'check' : 'x'" :size="16" :style="'color:var(--eo-ink)'" />
        <span>{{ testRes.ok ? '连接成功' : testRes.msg }}</span>
      </div>
    </Modal>
  </div>
</template>

<style scoped>
.typing { display: inline-flex; gap: 4px; align-items: center; }
.typing i { width: 7px; height: 7px; border-radius: 50%; background: var(--eo-primary); display: inline-block; animation: bounce 1s infinite; }
.typing i:nth-child(2) { animation-delay: .15s; }
.typing i:nth-child(3) { animation-delay: .3s; }
@keyframes bounce { 0%, 60%, 100% { transform: translateY(0); opacity: .5 } 30% { transform: translateY(-5px); opacity: 1 } }
</style>
