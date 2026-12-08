<script setup>
// ===== 画布标签页切换面板（竖屏底部卡片式） =====
// 只做展示与派发事件，标签数据与空间切换由 SpaceWorkspace 负责。
import { ref, watch, onUnmounted } from 'vue'
import Icon from '../../components/Icon.vue'

const props = defineProps({
  open: { type: Boolean, default: false },
  // [{ id, name, children, nodes, active }]
  tabs: { type: Array, default: () => [] },
  // [{ id, name, depth }]
  spaces: { type: Array, default: () => [] }
})
const emit = defineEmits(['close', 'switch', 'close-tab', 'add'])

// tabs：标签列表 / pick：选择空间开新标签
const mode = ref('tabs')
watch(() => props.open, (v) => {
  if (v) mode.value = 'tabs'
  if (v) window.addEventListener('keydown', onKey)
  else window.removeEventListener('keydown', onKey)
})
onUnmounted(() => window.removeEventListener('keydown', onKey))
function onKey(e) { if (e.key === 'Escape') emit('close') }
</script>

<template>
  <Teleport to="body">
    <transition name="tp">
      <div v-if="open" class="tp-wrap">
        <div class="tp-scrim" @click="emit('close')"></div>
        <section class="tp-sheet" role="dialog" aria-label="标签页">
          <div class="tp-grip"></div>
          <header class="tp-head">
            <div>
              <div class="tp-kicker">TABS</div>
              <div class="tp-title">{{ mode === 'tabs' ? '标签页' : '选择空间' }}</div>
            </div>
            <button class="tp-x" aria-label="关闭" @click="emit('close')"><Icon name="close" :size="16" /></button>
          </header>

          <div class="tp-body">
            <div v-if="mode === 'tabs'" class="tp-grid">
              <button v-for="t in tabs" :key="t.id" class="tp-card" :class="{ on: t.active }"
                @click="emit('switch', t.id)">
                <span class="tp-card__x" role="button" aria-label="关闭标签" title="关闭标签"
                  @click.stop="emit('close-tab', t.id)"><Icon name="close" :size="13" /></span>
                <span class="tp-thumb"><Icon :name="t.nodes ? 'frame' : 'folder'" :size="26" /></span>
                <span class="tp-name">{{ t.name }}</span>
                <span class="tp-meta">{{ t.children }} 个子空间 · {{ t.nodes }} 张卡片</span>
              </button>
              <div v-if="!tabs.length" class="tp-empty">还没有打开的标签</div>
            </div>

            <div v-else class="tp-pick">
              <p class="tp-hint">选择一个空间，在新标签中打开</p>
              <button v-for="s in spaces" :key="s.id" class="tp-pick-row"
                :style="{ paddingLeft: 10 + s.depth * 14 + 'px' }" @click="emit('add', s.id)">
                <Icon :name="s.depth === 0 ? 'globe' : 'folder'" :size="15" />
                <span class="tp-pick-name">{{ s.name }}</span>
                <Icon name="plus" :size="13" class="tp-pick-add" />
              </button>
            </div>
          </div>

          <footer class="tp-foot">
            <button class="tp-btn" @click="mode = mode === 'tabs' ? 'pick' : 'tabs'">
              <Icon :name="mode === 'tabs' ? 'plus' : 'chevron-left'" :size="15" />
              <span>{{ mode === 'tabs' ? '新建标签' : '返回' }}</span>
            </button>
            <span class="tp-count">{{ tabs.length }} 个标签页</span>
            <button class="tp-btn primary" @click="emit('close')">完成</button>
          </footer>
        </section>
      </div>
    </transition>
  </Teleport>
</template>

<style scoped>
.tp-wrap { position: fixed; inset: 0; z-index: 80; display: flex; flex-direction: column; justify-content: flex-end; }
.tp-scrim {
  position: absolute; inset: 0;
  background: rgba(24, 23, 21, .30);
  backdrop-filter: blur(6px); -webkit-backdrop-filter: blur(6px);
}
.tp-sheet {
  position: relative; z-index: 1;
  max-height: 76vh; display: flex; flex-direction: column;
  background: var(--eo-bg, #FAF9F6);
  border-radius: 22px 22px 0 0;
  box-shadow: 0 -18px 48px -24px rgba(24, 23, 21, .45);
  padding-bottom: calc(env(safe-area-inset-bottom, 0px) + 12px);
}
.tp-grip { width: 38px; height: 4px; border-radius: 99px; background: var(--eo-glass-border); margin: 8px auto 0; flex: none; }
.tp-head { flex: none; display: flex; align-items: center; justify-content: space-between; padding: 10px 18px 8px; }
.tp-kicker { font-size: 10px; font-weight: 700; letter-spacing: .14em; color: var(--eo-ink-faint); }
.tp-title { font-size: 17px; font-weight: 800; color: var(--eo-ink); margin-top: 2px; }
.tp-x {
  width: 32px; height: 32px; border-radius: 50%;
  display: flex; align-items: center; justify-content: center;
  background: var(--eo-chip); color: var(--eo-ink-soft);
}
.tp-x:active { transform: scale(.94); }

.tp-body { flex: 1 1 auto; min-height: 0; overflow-y: auto; padding: 4px 14px 8px; -webkit-overflow-scrolling: touch; }
.tp-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
.tp-card {
  position: relative; min-width: 0; text-align: left;
  display: flex; flex-direction: column; gap: 2px;
  padding: 10px 10px 12px; border-radius: 16px;
  background: var(--eo-card, #FFFFFF);
  border: 1px solid var(--eo-glass-border);
  box-shadow: var(--eo-shadow-soft, 0 8px 18px -14px rgba(44, 44, 44, .18));
  transition: transform .18s ease, border-color .18s ease;
}
.tp-card:active { transform: scale(.97); }
.tp-card.on { border-color: var(--eo-primary); box-shadow: 0 0 0 1.5px var(--eo-primary) inset; }
.tp-card__x {
  position: absolute; top: 6px; right: 6px; z-index: 2;
  width: 24px; height: 24px; border-radius: 50%;
  display: flex; align-items: center; justify-content: center;
  background: var(--eo-chip); color: var(--eo-ink-soft);
}
.tp-card__x:active { transform: scale(.9); }
.tp-thumb {
  display: flex; align-items: center; justify-content: center;
  height: 56px; border-radius: 11px; margin-bottom: 6px;
  background: var(--eo-chip); color: var(--eo-ink-soft);
  background-image: radial-gradient(var(--eo-glass-border) 1px, transparent 1px);
  background-size: 12px 12px;
}
.tp-name {
  font-size: 13px; font-weight: 700; color: var(--eo-ink);
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis; padding-right: 18px;
}
.tp-meta { font-size: 10.5px; color: var(--eo-ink-faint); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.tp-empty { grid-column: 1 / -1; padding: 30px 0; text-align: center; font-size: 13px; color: var(--eo-ink-faint); }

.tp-pick { display: flex; flex-direction: column; gap: 4px; }
.tp-hint { margin: 2px 2px 6px; font-size: 12px; color: var(--eo-ink-faint); }
.tp-pick-row {
  display: flex; align-items: center; gap: 10px;
  min-height: 44px; padding-right: 12px; border-radius: 12px;
  background: var(--eo-chip); color: var(--eo-ink); font-size: 14px; text-align: left;
}
.tp-pick-row:active { background: var(--eo-glass); }
.tp-pick-name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.tp-pick-add { color: var(--eo-ink-faint); }

.tp-foot {
  flex: none; display: flex; align-items: center; gap: 10px;
  padding: 10px 14px 4px; border-top: 1px solid var(--eo-glass-border);
}
.tp-btn {
  display: flex; align-items: center; gap: 5px;
  height: 38px; padding: 0 14px; border-radius: 999px;
  background: var(--eo-chip); color: var(--eo-ink); font-size: 13px; font-weight: 700;
}
.tp-btn:active { transform: scale(.97); }
.tp-btn.primary { background: var(--eo-primary); color: #FFFFFF; }
.tp-count { flex: 1; text-align: center; font-size: 12px; color: var(--eo-ink-faint); }

.tp-enter-active, .tp-leave-active { transition: opacity .2s ease; }
.tp-enter-active .tp-sheet, .tp-leave-active .tp-sheet { transition: transform .28s cubic-bezier(.22, 1, .36, 1); }
.tp-enter-from, .tp-leave-to { opacity: 0; }
.tp-enter-from .tp-sheet, .tp-leave-to .tp-sheet { transform: translateY(18px); }
</style>
