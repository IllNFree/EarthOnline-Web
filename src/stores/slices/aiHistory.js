// ===== AI 对话历史 Slice =====
// 独立 localStorage 持久化（与存档分开，避免聊天记录污染主存档）
import { ref } from 'vue'

const AI_HISTORY_KEY = 'eo_ai_history_v1'

function load() {
  try { return JSON.parse(localStorage.getItem(AI_HISTORY_KEY) || '[]') } catch (e) { return [] }
}
function save(h) {
  try { localStorage.setItem(AI_HISTORY_KEY, JSON.stringify(h.slice(-200))) } catch (e) {}
}

export function createAIHistorySlice() {
  const aiHistory = ref(load())

  function pushAi(role, content) {
    aiHistory.value.push({ id: 'm' + Date.now(), role, content, ts: Date.now() })
    save(aiHistory.value)
  }
  function pushAiStreaming(role) {
    const id = 'm' + Date.now()
    aiHistory.value.push({ id, role, content: '', ts: Date.now() })
    save(aiHistory.value)
    return id
  }
  function appendAiToken(id, delta) {
    const m = aiHistory.value.find((x) => x.id === id)
    if (m) m.content += delta
    save(aiHistory.value)
  }
  function clearAiHistory() { aiHistory.value = []; save([]) }
  function persistAi() { save(aiHistory.value) }

  return { aiHistory, pushAi, pushAiStreaming, appendAiToken, clearAiHistory, persistAi }
}
