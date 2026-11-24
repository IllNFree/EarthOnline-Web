// ===== 全局右键菜单映射：PAGE_MENUS =====
// 每页用独立函数返回数组，避免共享对象被后续 data-ctx 追加污染。
// 工厂函数签名：(ctxGo, ctxQuickAdd, ctxMusicMenu, routerPush) => [{ icon, label, action }]
import { getCanvasPlayer } from './audioPlayer.js'

export function createContextMenus({ ctxGo, ctxQuickAdd, routerPush }) {
  function ctxMusicMenu() {
    let p = null; let st = null
    try { p = getCanvasPlayer(); st = p.getState() } catch (e) {}
    const isPlaying = !!(st && st.playing)
    const items = [{
      icon: isPlaying ? 'pause' : 'play',
      label: isPlaying ? '暂停' : '播放',
      action: () => { try { isPlaying ? p.pause() : p.play() } catch (e) {} }
    }]
    if (st && st.current) {
      items.push({ icon: 'arrowleft', label: '上一首', action: () => { try { p.previous() } catch (e) {} } })
      items.push({ icon: 'arrow', label: '下一首', action: () => { try { p.next() } catch (e) {} } })
    }
    items.push(ctxGo('home', '返回画布', '/'))
    return items
  }

  const PAGE_MENUS = {
    home: () => [
      ctxGo('image', '上传照片', '/album?add=1'),
      ctxGo('tasks', '新建任务', '/tasks?add=1'),
      ctxGo('note', '写笔记', '/notes?add=1'),
      ctxGo('wallet', '记一笔', '/ledger')
    ],
    tasks: () => [
      ctxQuickAdd('plus', '新建任务'),
      ctxGo('trash', '回收站', '/trash'),
      ctxGo('chart', '数据中心', '/stats'),
      ctxGo('settings', '设置', '/settings')
    ],
    notes: () => [
      ctxQuickAdd('plus', '写笔记'),
      ctxGo('trash', '回收站', '/trash'),
      ctxGo('chart', '数据中心', '/stats'),
      ctxGo('settings', '设置', '/settings')
    ],
    ledger: () => [
      ctxQuickAdd('plus', '记一笔'),
      ctxGo('chart', '数据中心', '/stats'),
      ctxGo('tasks', '任务', '/tasks'),
      ctxGo('settings', '设置', '/settings')
    ],
    album: () => [
      ctxQuickAdd('plus', '添加照片'),
      ctxGo('backpack', '背包', '/backpack'),
      ctxGo('map-pin', '足迹', '/map'),
      ctxGo('chart', '数据中心', '/stats'),
      ctxGo('settings', '设置', '/settings')
    ],
    backpack: () => [
      ctxGo('album', '相册', '/album'),
      ctxGo('achievements', '成就殿堂', '/achievements'),
      ctxGo('settings', '设置', '/settings')
    ],
    achievements: () => [
      ctxGo('user', '个人主页', '/profile'),
      ctxGo('chart', '数据中心', '/stats'),
      ctxGo('backpack', '背包', '/backpack')
    ],
    stats: () => [
      ctxGo('wallet', '记一笔', '/ledger'),
      ctxGo('tasks', '任务', '/tasks'),
      ctxGo('achievements', '成就殿堂', '/achievements')
    ],
    map: () => [
      ctxGo('album', '相册', '/album'),
      ctxGo('tasks', '任务', '/tasks'),
      ctxGo('user', '个人主页', '/profile')
    ],
    profile: () => [
      ctxGo('achievements', '成就殿堂', '/achievements'),
      ctxGo('album', '相册', '/album'),
      ctxGo('settings', '设置', '/settings')
    ],
    settings: () => [
      ctxGo('puzzle', '插件中心', '/plugins'),
      ctxGo('shield', '隐私政策', '/privacy'),
      ctxGo('file', '用户协议', '/terms'),
      ctxGo('trash', '回收站', '/trash')
    ],
    plugins: () => [
      ctxGo('settings', '设置', '/settings'),
      ctxGo('shield', '隐私政策', '/privacy'),
      ctxGo('file', '用户协议', '/terms')
    ],
    steam: () => [
      ctxGo('chart', '数据中心', '/stats'),
      ctxGo('achievements', '成就殿堂', '/achievements'),
      ctxGo('settings', '设置', '/settings')
    ],
    trash: () => [
      ctxGo('tasks', '任务', '/tasks'),
      ctxGo('note', '笔记', '/notes'),
      ctxGo('settings', '设置', '/settings')
    ],
    privacy: () => [
      ctxGo('settings', '设置', '/settings'),
      ctxGo('file', '用户协议', '/terms')
    ],
    terms: () => [
      ctxGo('settings', '设置', '/settings'),
      ctxGo('shield', '隐私政策', '/privacy')
    ],
    ai: () => [
      ctxGo('tasks', '任务', '/tasks'),
      ctxGo('note', '笔记', '/notes'),
      ctxGo('puzzle', '插件中心', '/plugins')
    ],
    music: ctxMusicMenu
  }

  function ctxFallback() {
    return [
      ctxGo('tasks', '新建任务', '/tasks?add=1'),
      ctxGo('note', '写笔记', '/notes?add=1'),
      ctxGo('wallet', '记一笔', '/ledger')
    ]
  }

  return { PAGE_MENUS, ctxMusicMenu, ctxFallback }
}
