// ===== 撤销/重做 + 时光机 Slice =====
// 会话内快照栈，不落库避免存档膨胀
import { ref } from 'vue'

export function createHistorySlice({ data, persist, showToast }) {
  const undoStack = []
  const redoStack = []
  const canUndo = ref(false)
  const canRedo = ref(false)

  function snapshotData() { try { return JSON.stringify(data) } catch (e) { return '{}' } }

  function pushHistory() {
    try {
      undoStack.push(snapshotData())
      if (undoStack.length > 80) undoStack.shift()
      redoStack.length = 0
      canUndo.value = undoStack.length > 0
      canRedo.value = false
    } catch (e) {}
  }
  function undo() {
    if (!undoStack.length) return
    try {
      redoStack.push(snapshotData())
      Object.assign(data, JSON.parse(undoStack.pop()))
      persist()
      canUndo.value = undoStack.length > 0
      canRedo.value = true
      showToast('已撤销')
    } catch (e) {}
  }
  function redo() {
    if (!redoStack.length) return
    try {
      undoStack.push(snapshotData())
      Object.assign(data, JSON.parse(redoStack.pop()))
      persist()
      canUndo.value = true
      canRedo.value = redoStack.length > 0
      showToast('已重做')
    } catch (e) {}
  }

  // 时光机：重大操作前自动留底，可一键还原
  const timeMachine = ref([])
  function snapshotTimeMachine(label) {
    try {
      timeMachine.value.unshift({ label: label || '快照', ts: Date.now(), data: JSON.parse(snapshotData()) })
      if (timeMachine.value.length > 12) timeMachine.value.pop()
    } catch (e) {}
  }
  function restoreTimeMachine(i) {
    const s = timeMachine.value[i]
    if (!s) return
    pushHistory()
    Object.assign(data, s.data)
    persist()
    showToast('已还原到「' + s.label + '」')
  }

  return { pushHistory, undo, redo, canUndo, canRedo, snapshotTimeMachine, restoreTimeMachine, timeMachine }
}
