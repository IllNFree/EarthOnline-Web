<script setup>
// ===== 全局搜索面板 =====
// 6 类聚合 + 直达路由；Ctrl+K 唤起，Esc 关闭
import { ref, computed, watchEffect, nextTick } from 'vue'
import { useAppStore } from '../stores/app.js'
import Icon from './Icon.vue'

const store = useAppStore()
const emit = defineEmits(['close', 'go'])

const searchInputEl = ref(null)
const resultCount = computed(() => store.searchResults.reduce((n, g) => n + g.items.length, 0))

function closeSearch() { emit('close') }
function goResult(g, it) {
  // v3.1.0 第⑩项：空间结果直达（跳过路由，直接切当前空间）
  if (g.type === 'space') {
    const gSpace = window.__eoSpace
    if (gSpace && gSpace.ws && gSpace.ws.setSpace(it.id)) {
      gSpace.ws.touch && gSpace.ws.touch('space:search')
      store.showToast('已进入空间：' + it.title)
    }
    closeSearch()
    return
  }
  emit('go', g.route)
  closeSearch()
}

// 弹窗打开时自动聚焦输入框
watchEffect(async () => {
  if (store.searchOpen) {
    await nextTick()
    const el = document.getElementById('eo-global-search')
    if (el) { searchInputEl.value = el; el.focus() }
  }
})
</script>

<template>
  <transition name="fade">
    <div v-if="store.searchOpen" class="search-mask" @click.self="closeSearch">
      <div class="search-panel glass glass-strong">
        <div class="search-field">
          <Icon name="search" :size="18" />
          <input id="eo-global-search" v-model="store.searchQuery" placeholder="搜索任务 / 物品 / 收藏 / 笔记 / 足迹 / 成就 / 空间" />
          <button class="ghost-btn" @click="closeSearch"><Icon name="x" :size="16" /></button>
        </div>
        <div class="search-body">
          <div v-if="!store.searchQuery.trim()" class="muted" style="text-align:center;padding:30px">输入关键词开始检索全站数据</div>
          <template v-else>
            <div v-for="g in store.searchResults" :key="g.type" class="search-group">
              <div class="search-group__title"><Icon :name="g.icon" :size="14" /> {{ g.label }} · {{ g.items.length }}</div>
              <button v-for="it in g.items" :key="it.id" class="search-item" @click="goResult(g, it)">
                <span style="font-weight:600">{{ it.title }}</span>
                <span class="muted" style="font-size:12px">{{ it.sub }}</span>
              </button>
            </div>
            <div v-if="!resultCount" class="muted" style="text-align:center;padding:30px">没有匹配的内容</div>
          </template>
        </div>
      </div>
    </div>
  </transition>
</template>

<!-- 样式必须随组件走（scoped）：此前写在 App.vue 的 scoped 块里，
     子组件内部元素匹配不上父作用域 → 面板宽度/max-height/输入框样式全部失效（桌面端瘦条 bug 根因） -->
<style scoped>
.search-mask {
  position: fixed; top: var(--eo-titlebar-h, 0px); left: 0; right: 0; bottom: 0; z-index: 70;
  background: rgba(28, 28, 27, .34); backdrop-filter: blur(6px);
  display: flex; justify-content: center; padding: 10vh 14px 24px;
}
.search-panel {
  width: 100%; max-width: 560px; max-height: 74vh;
  display: flex; flex-direction: column; overflow: hidden;
  border-radius: var(--eo-radius);
}
.search-field { display: flex; align-items: center; gap: 8px; padding: 12px 14px; border-bottom: 1px solid var(--eo-glass-border); }
.search-field input { flex: 1; min-width: 0; border: none; background: transparent; font-size: 15px; outline: none; }
.search-body { overflow-y: auto; padding: 8px 10px 14px; }
.search-group { margin-bottom: 10px; }
.search-group__title {
  display: flex; align-items: center; gap: 6px;
  padding: 6px 8px; font-size: 11px; font-weight: 700; letter-spacing: .08em;
  color: var(--eo-primary-deep);
}
.search-item {
  display: flex; flex-direction: column; align-items: flex-start; gap: 2px;
  width: 100%; padding: 9px 12px; border-radius: 12px; text-align: left;
  transition: background .16s ease, transform .16s ease;
}
.search-item:hover { transform: translateY(var(--eo-lift)); box-shadow: var(--eo-shadow-lift); opacity: 1; }
</style>
