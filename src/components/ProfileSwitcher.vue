<script setup>
// v3.1.4 地球档案切换（从 AccountSwitcher 拆出，嵌入 Profile.vue）
import { computed, ref } from 'vue'
import { useAppStore } from '../stores/app.js'
import { downloadBackup } from '../lib/backup.js'
import Icon from './Icon.vue'

const store = useAppStore()
const message = ref('')
const newName = ref('')
const showNew = ref(false)
const confirmId = ref('')

const liveProfiles = computed(() => (store.profiles || []).filter((p) => !p.deletedAt))
const deletedProfiles = computed(() => (store.profiles || []).filter((p) => p.deletedAt))
const active = computed(() => liveProfiles.value.find((p) => p.id === store.activeProfileId) || null)
const confirmProfile = computed(() => liveProfiles.value.find((p) => p.id === confirmId.value) || null)

function backup() {
  try {
    downloadBackup(store.data, '地球Online-' + (active.value ? active.value.name : '默认档案') + '-' + new Date().toISOString().slice(0, 10) + '.json')
    message.value = '已导出当前档案备份'
  } catch (e) { message.value = '导出失败，请稍后重试' }
}

async function doSwitch(id) {
  if (id === store.activeProfileId) { message.value = '已是当前档案'; return }
  await store.switchProfile(id)
}

function createP() {
  const n = newName.value.trim()
  if (!n) { message.value = '请填写档案名称'; return }
  store.addProfile(n)
  newName.value = ''
  showNew.value = false
  message.value = '已创建，可点击切换进入'
}

function askDelete(p) { confirmId.value = p.id }
function backupAndDelete() {
  if (!confirmProfile.value) return
  backup()
  const r = store.removeProfile(confirmId.value)
  confirmId.value = ''
  message.value = r.ok ? '档案已删除，30 天内可恢复' : (r.error || '删除失败')
}
function doRestore(id) {
  const r = store.restoreProfileById(id)
  message.value = r.ok ? '已恢复档案' : (r.error || '恢复失败')
}
</script>

<template>
  <div class="ps">
    <div class="ps-head">
      <b>地球档案</b>
      <span class="ps-sub">当前：{{ active ? active.name : '默认档案' }}</span>
    </div>

    <div v-if="message" class="ps-msg">{{ message }}</div>

    <div class="ps-list">
      <button v-for="p in liveProfiles" :key="p.id" class="ps-row" :class="{ on: p.id === store.activeProfileId }"
        @click="doSwitch(p.id)">
        <span class="ps-ava">{{ (p.name || '档').slice(0, 1) }}</span>
        <span class="ps-row__txt">
          <b>{{ p.name }}</b>
          <i>{{ p.id === store.activeProfileId ? '当前档案' : '点击切换（会重新载入）' }}</i>
        </span>
        <Icon v-if="p.id === store.activeProfileId" name="check" :size="14" />
        <span v-else-if="p.id !== 'default'" class="ps-del" title="删除档案" @click.stop="askDelete(p)">
          <Icon name="trash" :size="13" />
        </span>
      </button>
    </div>

    <div v-if="confirmProfile" class="ps-confirm">
      <p>删除「{{ confirmProfile.name }}」后 30 天内可恢复。删除前会先导出一份备份。</p>
      <div class="ps-confirm__b">
        <button class="ps-b" @click="backupAndDelete">导出并删除</button>
        <button class="ps-b ghost" @click="confirmId = ''">取消</button>
      </div>
    </div>

    <div v-if="showNew" class="ps-form">
      <input v-model="newName" placeholder="新档案名称，如：工作 / 旅行" maxlength="20" @keyup.enter="createP" />
      <button class="ps-b" @click="createP">创建</button>
      <button class="ps-b ghost" @click="showNew = false">取消</button>
    </div>
    <button v-else class="ps-add" @click="showNew = true"><Icon name="plus" :size="14" /> 新建档案</button>

    <div v-if="deletedProfiles.length" class="ps-trash">
      <div class="ps-sub">回收站 · 保留 30 天</div>
      <div v-for="p in deletedProfiles" :key="p.id" class="ps-row small">
        <span class="ps-row__txt">
          <b>{{ p.name }}</b>
          <i>剩 {{ store.profileDaysLeft(p) }} 天可恢复</i>
        </span>
        <button class="ps-b ghost" @click="doRestore(p.id)"><Icon name="undo" :size="12" /> 恢复</button>
      </div>
    </div>

    <button class="ps-foot" @click="backup"><Icon name="download" :size="14" /> 导出当前档案备份</button>
  </div>
</template>

<style scoped>
.ps { background: var(--eo-glass); border: 1px solid var(--eo-glass-border); border-radius: 14px; padding: 14px; display: flex; flex-direction: column; gap: 10px; box-shadow: var(--eo-shadow-soft); }
.ps-head { display: flex; align-items: center; justify-content: space-between; }
.ps-head b { font-size: 13px; font-weight: 700; }
.ps-sub { font-size: 11px; color: var(--eo-ink-faint); }
.ps-msg { font-size: 11px; color: var(--eo-primary-deep); background: var(--eo-chip); border-radius: 8px; padding: 6px 10px; }
.ps-list { display: flex; flex-direction: column; gap: 2px; }
.ps-row { display: flex; align-items: center; gap: 9px; padding: 8px; border-radius: 10px; border: 1px solid transparent; background: transparent; cursor: pointer; text-align: left; font: inherit; color: inherit; }
.ps-row:hover { background: var(--eo-chip); }
.ps-row.on { background: var(--eo-glass); border-color: var(--eo-glass-border); }
.ps-row.small { cursor: default; }
.ps-ava { width: 30px; height: 30px; border-radius: 9px; background: var(--eo-primary); color: #fff; font-size: 12px; font-weight: 700; display: flex; align-items: center; justify-content: center; flex: none; }
.ps-row__txt { display: flex; flex-direction: column; min-width: 0; flex: 1; }
.ps-row__txt b { font-size: 12px; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ps-row__txt i { font-size: 10px; font-style: normal; color: var(--eo-ink-faint); }
.ps-del { width: 24px; height: 24px; border-radius: 7px; display: flex; align-items: center; justify-content: center; color: var(--eo-ink-faint); flex: none; }
.ps-del:hover { background: var(--eo-chip); color: var(--eo-primary-deep); }
.ps-confirm { border: 1px dashed var(--eo-glass-border); border-radius: 10px; padding: 10px; background: var(--eo-glass); }
.ps-confirm p { margin: 0 0 8px; font-size: 11px; line-height: 1.6; color: var(--eo-ink-soft); }
.ps-confirm__b { display: flex; gap: 6px; }
.ps-b { border: 0; border-radius: 8px; background: var(--eo-primary); color: #fff; font-size: 11.5px; font-weight: 600; padding: 7px 12px; cursor: pointer; display: inline-flex; align-items: center; gap: 4px; }
.ps-b.ghost { background: var(--eo-chip); color: var(--eo-ink-soft); }
.ps-add { border: 1px dashed var(--eo-glass-border); background: transparent; color: var(--eo-ink-soft); font-size: 12px; padding: 9px; border-radius: 10px; cursor: pointer; display: flex; align-items: center; justify-content: center; gap: 5px; }
.ps-add:hover { background: var(--eo-chip); color: var(--eo-primary-deep); }
.ps-form { display: flex; gap: 6px; }
.ps-form input { flex: 1; min-width: 0; border: 1px solid var(--eo-glass-border); background: var(--eo-surface); color: var(--eo-ink); border-radius: 8px; padding: 8px 10px; font-size: 11.5px; outline: 0; }
.ps-form input:focus { border-color: var(--eo-primary); }
.ps-sub { font-size: 10.5px; color: var(--eo-ink-faint); letter-spacing: .04em; }
.ps-trash { border-top: 1px solid var(--eo-glass-border); padding-top: 8px; display: flex; flex-direction: column; gap: 2px; }
.ps-foot { border: 0; background: transparent; color: var(--eo-ink-faint); font-size: 11px; padding: 7px; border-radius: 8px; cursor: pointer; display: flex; align-items: center; justify-content: center; gap: 5px; }
.ps-foot:hover { background: var(--eo-chip); color: var(--eo-primary-deep); }
</style>
