// ===== 持久化 Slice：persist / flushSave / storageInfo =====
// 依赖 data (reactive) + reportSaveError (UI 回调)
import { reactive, ref } from 'vue'
import { saveState, getStorageStats, requestPersist, setStorageErrorHandler } from '../../lib/storage.js'

export function createPersistSlice({ data, reportSaveError }) {
  let saveTimer = null
  const persistListeners = []
  function onPersist(fn) { if (typeof fn === 'function') persistListeners.push(fn) }

  // 存储健康度：体积 / 配额 / 保存状态（设置页展示）
  const storageInfo = reactive({
    mainBytes: 0, mediaBytes: 0, mediaCount: 0, usage: null, quota: null,
    persisted: null, fallback: false, ok: true, error: '', checkedAt: 0
  })

  function persist() {
    clearTimeout(saveTimer)
    saveTimer = setTimeout(() => {
      saveState(JSON.parse(JSON.stringify(data))).then((r) => {
        if (r && !r.ok) reportSaveError(r.error || '未知原因')
        else { storageInfo.ok = true; storageInfo.error = '' }
      }).catch((e) => reportSaveError(e && e.message ? e.message : '写入异常'))
      persistListeners.forEach((f) => { try { f() } catch (e) {} })
    }, 250)
  }
  async function flushSave() {
    clearTimeout(saveTimer)
    const r = await saveState(JSON.parse(JSON.stringify(data)))
    if (r && !r.ok) reportSaveError(r.error || '未知原因')
    return r
  }
  async function refreshStorage() {
    try {
      const st = await getStorageStats()
      Object.assign(storageInfo, st, { checkedAt: Date.now() })
      return st
    } catch (e) { return null }
  }
  async function persistStorage() {
    const ok = await requestPersist()
    storageInfo.persisted = ok
    return ok
  }

  return { persist, flushSave, refreshStorage, persistStorage, onPersist, storageInfo, reportSaveError }
}
