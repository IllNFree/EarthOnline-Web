// ===== 成就反馈 Slice =====
import { ref } from 'vue'
import { AudioService } from '../../services/AudioService.js'

export function createAchievementSlice() {
  const achievementFeed = ref([])
  let achSeq = 0

  function notifyAchievement(meta) {
    if (!meta || !meta.key) return
    const id = ++achSeq
    achievementFeed.value.push(Object.assign({ id, leaving: false }, meta))
    AudioService.play()
    setTimeout(() => dismissAchievement(id), 6000)
  }
  function dismissAchievement(id) {
    const it = achievementFeed.value.find((x) => x.id === id)
    if (!it || it.leaving) return
    it.leaving = true
    setTimeout(() => {
      achievementFeed.value = achievementFeed.value.filter((x) => x.id !== id)
    }, 600)
  }

  return { achievementFeed, notifyAchievement, dismissAchievement }
}
