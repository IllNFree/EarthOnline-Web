// ===== 主题/外观 Slice =====
// 纯 DOM 操作：设置 data-theme / 玻璃质感变量 / 强调色
export function createThemeSlice({ data, persist, bumpMilestone, syncAchievements, showToast }) {
  function setTheme(t) {
    try { localStorage.setItem('eo_theme', t) } catch (e) {}
    applyTheme(t)
    const changed = bumpMilestone(data, 'themeSwitch', 1)
    if (changed) { syncAchievements(data); persist() }
  }

  function applyTheme(themeOverride) {
    let dark = (themeOverride || 'auto') === 'dark'
    if (themeOverride === 'auto') dark = typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches
    document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light')
    applyAppearance(data.cardAlpha, dark)
    applyAccent(data.accent)
  }

  // 玻璃质感随透明度同步淡出；卡片过透明时给文字加浅色描边阴影
  function applyAppearance(cardAlpha, dark) {
    const raw = Number(cardAlpha)
    const a = isFinite(raw) ? Math.min(1, Math.max(0, raw)) : 0.5
    const sheen = Math.min(1, a * 2)
    const base = dark ? '30, 30, 28' : '255, 255, 255'
    const r = document.documentElement.style
    r.setProperty('--eo-glass', 'rgba(' + base + ', ' + a + ')')
    r.setProperty('--eo-glass-strong', 'rgba(' + base + ', ' + Math.min(1, a + 0.18) + ')')
    r.setProperty('--eo-glass-hi', dark
      ? 'rgba(255, 255, 255, ' + (0.20 * sheen).toFixed(3) + ')'
      : 'rgba(255, 255, 255, ' + (0.95 * sheen).toFixed(3) + ')')
    r.setProperty('--eo-glass-border', dark
      ? 'rgba(255, 255, 255, ' + (0.14 * sheen).toFixed(3) + ')'
      : 'rgba(234, 231, 225, ' + (0.90 * sheen).toFixed(3) + ')')
    r.setProperty('--eo-glass-sheen', sheen.toFixed(3))
    r.setProperty('--eo-glass-blur', a < 0.02 ? '0px' : '22px')
    r.setProperty('--eo-wall-blur', (Number(data.wallBlur) || 0) + 'px')
    r.setProperty('--eo-glass-text-shade', a < 0.42
      ? (dark ? '0 1px 3px rgba(44, 44, 44, .6)' : '0 1px 3px rgba(255,255,255,.75)')
      : 'none')
    try { document.body.setAttribute('data-photo-frame', data.photoFrame === false ? 'none' : 'frame') } catch (e) {}
  }

  function hexToRgb(hex) {
    const h = String(hex || '').replace('#', '')
    if (h.length === 3) return [parseInt(h[0] + h[0], 16), parseInt(h[1] + h[1], 16), parseInt(h[2] + h[2], 16)]
    if (h.length === 6) return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)]
    return [44, 44, 44]
  }
  function hexToRgba(hex, a) { const [r, g, b] = hexToRgb(hex); return 'rgba(' + r + ',' + g + ',' + b + ',' + a + ')' }
  function applyAccent() {
    const v = data.accent
    const r = document.documentElement.style
    if (!v) {
      r.removeProperty('--eo-primary'); r.removeProperty('--eo-primary-deep')
      r.removeProperty('--eo-accent'); r.removeProperty('--eo-glow')
      return
    }
    const deep = hexToRgba(v, 1)
    const [rr, gg, bb] = hexToRgb(v)
    const d = (c) => Math.max(0, Math.min(255, Math.round(c * 0.82)))
    r.setProperty('--eo-primary', v)
    r.setProperty('--eo-primary-deep', 'rgb(' + d(rr) + ',' + d(gg) + ',' + d(bb) + ')')
    r.setProperty('--eo-accent', v)
    r.setProperty('--eo-glow', hexToRgba(v, 0.4))
  }
  function setAccent(v) { data.accent = v || ''; persist(); applyAccent() }
  function setPhotoFrame(v) {
    data.photoFrame = !!v
    persist()
    applyAppearance(data.cardAlpha, document.documentElement.getAttribute('data-theme') === 'dark')
  }

  return { setTheme, applyTheme, applyAppearance, applyAccent, setAccent, setPhotoFrame, hexToRgb, hexToRgba }
}
