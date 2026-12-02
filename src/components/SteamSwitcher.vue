<script setup>
// v3.1.4 Steam 账号切换（从 AccountSwitcher 拆出，嵌入 Steam.vue 随插件开关）
import { computed, ref } from 'vue'
import { useAppStore } from '../stores/app.js'
import Icon from './Icon.vue'

const store = useAppStore()
const message = ref('')
const steamConfirm = ref('')
const confirmSteamAcc = computed(() => steamAccounts.value.find((a) => a.id === steamConfirm.value) || null)
const showSteamForm = ref(false)
const sf = ref({ name: '', apiKey: '', steamId: '', proxy: '' })
const steamAccounts = computed(() => store.data.steamAccounts || [])

function isActiveSteam(a) {
  const cur = store.data.steam || {}
  return !!a.steamId && String(cur.steamId) === String(a.steamId)
}
function doSwitchSteam(id) {
  const r = store.switchSteamAccount(id)
  message.value = r.ok ? '已切换 Steam 账号' : (r.error || '切换失败')
  steamConfirm.value = ''
}
function addSteam() {
  const steamId = sf.value.steamId.trim()
  if (!/^\d{6,20}$/.test(steamId)) { message.value = '请填写正确的 Steam ID（6-20 位数字）'; return }
  store.saveSteamAccount({ ...sf.value })
  sf.value = { name: '', apiKey: '', steamId: '', proxy: '' }
  showSteamForm.value = false
  message.value = '已保存 Steam 账号'
}
</script>

<template>
  <div class="ss">
    <div class="ss-head">
      <b>Steam 账号</b>
      <span class="ss-sub">多账号切换，密钥仅保存在本机</span>
    </div>

    <div v-if="message" class="ss-msg">{{ message }}</div>

    <div v-if="steamAccounts.length" class="ss-list">
      <button v-for="a in steamAccounts" :key="a.id" class="ss-row" :class="{ on: isActiveSteam(a) }"
        @click="doSwitchSteam(a.id)">
        <span class="ss-ava">
          <img v-if="a.avatar" :src="a.avatar" alt="" @error="e => e.target.style.visibility = 'hidden'" />
          <span v-else>{{ (a.name || 'S').slice(0, 1) }}</span>
        </span>
        <span class="ss-row__txt">
          <b>{{ a.name }}</b>
          <i>{{ String(a.steamId || '').slice(0, 8) }}…</i>
        </span>
        <Icon v-if="isActiveSteam(a)" name="check" :size="14" />
        <span v-else class="ss-del" title="删除账号" @click.stop="steamConfirm = a.id">
          <Icon name="trash" :size="13" />
        </span>
      </button>
    </div>
    <div v-else class="ss-empty">
      还没有保存的 Steam 账号。绑定成功后会自动记录，也可以手动添加。
    </div>

    <div v-if="confirmSteamAcc" class="ss-confirm">
      <p>删除 Steam 账号「{{ confirmSteamAcc.name }}」？只删除本机保存的绑定信息，不影响 Steam 账号本身。</p>
      <div class="ss-confirm__b">
        <button class="ss-b" @click="store.removeSteamAccount(confirmSteamAcc.id); steamConfirm = ''; message = '已删除账号记录'">确认删除</button>
        <button class="ss-b ghost" @click="steamConfirm = ''">取消</button>
      </div>
    </div>

    <form v-if="showSteamForm" class="ss-form col" @submit.prevent="addSteam">
      <input v-model="sf.name" placeholder="备注名（可选）" maxlength="20" />
      <input v-model="sf.apiKey" placeholder="Steam API Key" autocomplete="off" />
      <input v-model="sf.steamId" placeholder="Steam ID（17 位数字）" autocomplete="off" />
      <input v-model="sf.proxy" placeholder="CORS 代理前缀（可选）" autocomplete="off" />
      <div class="ss-confirm__b">
        <button class="ss-b" type="submit">保存账号</button>
        <button class="ss-b ghost" type="button" @click="showSteamForm = false">取消</button>
      </div>
    </form>
    <button v-else class="ss-add" @click="showSteamForm = true"><Icon name="plus" :size="14" /> 添加 Steam 账号</button>
    <p class="ss-note">密钥仅保存在本机，不会上传到任何服务器。</p>
  </div>
</template>

<style scoped>
.ss { background: var(--eo-glass); border: 1px solid var(--eo-glass-border); border-radius: 14px; padding: 14px; display: flex; flex-direction: column; gap: 10px; box-shadow: var(--eo-shadow-soft); }
.ss-head { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 4px; }
.ss-head b { font-size: 13px; font-weight: 700; }
.ss-sub { font-size: 11px; color: var(--eo-ink-faint); }
.ss-msg { font-size: 11px; color: var(--eo-primary-deep); background: var(--eo-chip); border-radius: 8px; padding: 6px 10px; }
.ss-list { display: flex; flex-direction: column; gap: 2px; }
.ss-row { display: flex; align-items: center; gap: 9px; padding: 8px; border-radius: 10px; border: 1px solid transparent; background: transparent; cursor: pointer; text-align: left; font: inherit; color: inherit; }
.ss-row:hover { background: var(--eo-chip); }
.ss-row.on { background: var(--eo-glass); border-color: var(--eo-glass-border); }
.ss-ava { width: 30px; height: 30px; border-radius: 9px; background: var(--eo-chip); color: var(--eo-primary-deep); font-size: 12px; font-weight: 700; display: flex; align-items: center; justify-content: center; flex: none; overflow: hidden; }
.ss-ava img { width: 100%; height: 100%; object-fit: cover; }
.ss-row__txt { display: flex; flex-direction: column; min-width: 0; flex: 1; }
.ss-row__txt b { font-size: 12px; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ss-row__txt i { font-size: 10px; font-style: normal; color: var(--eo-ink-faint); }
.ss-del { width: 24px; height: 24px; border-radius: 7px; display: flex; align-items: center; justify-content: center; color: var(--eo-ink-faint); flex: none; }
.ss-del:hover { background: var(--eo-chip); color: var(--eo-primary-deep); }
.ss-confirm { border: 1px dashed var(--eo-glass-border); border-radius: 10px; padding: 10px; background: var(--eo-glass); }
.ss-confirm p { margin: 0 0 8px; font-size: 11px; line-height: 1.6; color: var(--eo-ink-soft); }
.ss-confirm__b { display: flex; gap: 6px; }
.ss-b { border: 0; border-radius: 8px; background: var(--eo-primary); color: #fff; font-size: 11.5px; font-weight: 600; padding: 7px 12px; cursor: pointer; display: inline-flex; align-items: center; gap: 4px; }
.ss-b.ghost { background: var(--eo-chip); color: var(--eo-ink-soft); }
.ss-add { border: 1px dashed var(--eo-glass-border); background: transparent; color: var(--eo-ink-soft); font-size: 12px; padding: 9px; border-radius: 10px; cursor: pointer; display: flex; align-items: center; justify-content: center; gap: 5px; }
.ss-add:hover { background: var(--eo-chip); color: var(--eo-primary-deep); }
.ss-form { display: flex; gap: 6px; }
.ss-form.col { flex-direction: column; }
.ss-form input { flex: 1; min-width: 0; border: 1px solid var(--eo-glass-border); background: var(--eo-surface); color: var(--eo-ink); border-radius: 8px; padding: 8px 10px; font-size: 11.5px; outline: 0; }
.ss-form input:focus { border-color: var(--eo-primary); }
.ss-empty { font-size: 11.5px; line-height: 1.7; color: var(--eo-ink-soft); padding: 14px 10px; border: 1px dashed var(--eo-glass-border); border-radius: 10px; text-align: center; }
.ss-note { margin: 0; font-size: 10px; color: var(--eo-ink-faint); text-align: center; }
</style>
