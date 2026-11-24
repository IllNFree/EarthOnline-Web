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
function goResult(route) { emit('go', route); closeSearch() }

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
          <input id="eo-global-search" v-model="store.searchQuery" placeholder="搜索任务 / 物品 / 收藏 / 笔记 / 足迹 / 成就" />
          <button class="ghost-btn" @click="closeSearch"><Icon name="x" :size="16" /></button>
        </div>
        <div class="search-body">
          <div v-if="!store.searchQuery.trim()" class="muted" style="text-align:center;padding:30px">输入关键词开始检索全站数据</div>
          <template v-else>
            <div v-for="g in store.searchResults" :key="g.type" class="search-group">
              <div class="search-group__title"><Icon :name="g.icon" :size="14" /> {{ g.label }} · {{ g.items.length }}</div>
              <button v-for="it in g.items" :key="it.id" class="search-item" @click="goResult(g.route)">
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
