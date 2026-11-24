# 地球Online Web v3.0.1 体验分析与建议报告

> 分析日期：2026-11-24
> 分析方法：浏览器自动化全流程走查 + 源码深度审查
> 版本：v3.0.1（构建 2026-11-10）
> 技术栈：Vue 3.5 + Vite 6 + Pinia 2 + Vue Router 4 + PWA (workbox)

---

## 一、体验总评

**综合评分：★★★★☆ (4/5)** — 作为个人/小团队产品，这个完成度相当出色。

| 维度 | 评分 | 一句话总结 |
|------|------|-----------|
| 功能完整性 | ★★★★☆ | 11 个核心页面全部可用，CRUD 链路完整，无阻塞性 Bug |
| UI / 设计一致性 | ★★★★★ | 液态玻璃质感统一，StarLight 暖灰白主题贯彻到底，深浅色切换细腻 |
| 性能 | ★★★☆☆ | 加载可用但有明显 chunk 体积优化空间；画布模块 320KB 偏大 |
| 架构 | ★★★★☆ | 模块划分清晰，画布引擎/状态/服务层边界分明；但 Store 单一文件偏大 |
| 安全 | ★★★★☆ | XSS 有手动防护、插件有沙箱；但 Markdown sanitize 不完整、敏感信息明文存储 |
| 响应式 | ★★★★☆ | 桌面/移动端双模式自适应良好；但移动端导航层级偏深 |
| 可访问性 | ★★☆☆☆ | aria 覆盖不足；键盘导航支持弱；无 skip link |
| 交互流畅度 | ★★★★☆ | 页过渡顺滑（CSS out-in），撤回重做会话内可用；画布 KeepAlive 体验好 |

---

## 二、体验走查发现

### 2.1 全页面走查结果（全部 PASS）

| 页面 | 路由 | 核心功能 | 状态 |
|------|------|----------|------|
| 无限画布首页 | `/#/` | 日历聚合 / 待办 / 记账图表 / 足迹 / 相册 / 音乐 / 工具栏 | ✅ |
| 任务 | `/#/tasks` | 新建/编辑/状态流转/子任务/关联内容/删除入回收站 | ✅ |
| 笔记 | `/#/notes` | 新建/编辑/标签/富文本/BiLink | ✅ |
| 相册 | `/#/album` | 空状态友好/拖拽上传/标签分类 | ✅ |
| 足迹地图 | `/#/map` | 高德集成正常/搜索地点/点选标记 | ✅ |
| 背包 | `/#/backpack` | 物品/收藏双标签/列表视图切换 | ✅ |
| 记账 | `/#/ledger` | 收支/分类/图表/导出导入 | ✅ |
| 成就殿堂 | `/#/achievements` | 70 项成就/8 分类/进度追踪 | ✅ |
| 数据中心 | `/#/stats` | 日报周报年报/AI 生成报告入口 | ✅ |
| AI 中枢 | `/#/ai` | 配置流程清晰/需用户自行配置云端模型 | ✅ |
| 设置 | `/#/settings` | 主题/壁纸/存储/备份/云端同步/PWA 安装 | ✅ |

### 2.2 控制台 / 网络状态
- **控制台错误**：0 条（干净！）
- **网络请求**：全部 200（高德地图正常、云端同步 8787 端口本地无服务是预期行为）
- **版本信息**：v3.0.1 / MIT 许可

---

## 三、各维度深度分析与建议

### 3.1 性能 — P1

#### 问题清单

| 文件 | 大小 | 问题 | 建议 | 优先级 |
|------|------|------|------|--------|
| `pdf.worker.min-yatZIOMy.mjs` | **1343 KB** | PDF.js worker 是静态资源，即使不打开 PDF 也被打包 | 改为 `?worker` 动态导入 + 运行时下载，首屏零负担 | **P1** |
| `pdf-DFkNK1rO.js` | **357 KB** | PDF.js 主模块同上 | 同上，运行时按需加载 | **P1** |
| `HomeView-CRXTzXem.js` | **320 KB** | 无限画布单 chunk 过大 | 画布工具栏 / 节点渲染 / 脑图 子模块拆成 chunk | **P2** |
| `index-ym8T2-ij.js` | **574 KB** | 主包偏大 | chart.js + vue-chartjs 改为动态导入；motion-v 树摇优化 | **P2** |
| `pdfjs-dist` 依赖 | package.json | 整包引入 | 只用 PDF.js 的渲染能力，但带了完整 worker + 字体 + cmap，可改为按需子路径导入 | **P2** |

#### 做得好的
- ✅ VirtualList.vue 虚拟列表实现（固定行高，避免长列表 DOM 膨胀）
- ✅ layoutWorker.js Web Worker 跑布局算法（不阻塞 UI）
- ✅ 路由全部 `import(...)` 懒加载
- ✅ HomeView 用 `<KeepAlive>` 缓存（画布切出不销毁，视口原样保留）
- ✅ 存储二进制拆分（照片 dataURL 剥离到 blobs，主存档瘦身）
- ✅ PWA prompt 模式（不强制刷新，等用户主动确认）

#### 建议
```
pdf.worker 懒加载改法（示例）：
  const pdfjs = await import('pdfjs-dist/build/pdf.mjs')
  pdfjs.GlobalWorkerOptions.workerSrc = new URL(
    'pdfjs-dist/build/pdf.worker.min.mjs',
    import.meta.url
  ).toString()
```
效果预估：首屏 JS 减少 ~1.7MB（压缩前），移动端首访提速 30-40%。

---

### 3.2 架构 — P2 微调

#### 做得好的
- ✅ 模块职责分明：`stores/` (Pinia) + `services/` (业务) + `composables/` (复用) + `space/` (画布引擎) + `views/` (页面) + `components/` (UI)
- ✅ 画布引擎独立：`space/core/` 里 camera/workspace/entityRefs/quadtree/renderer 各司其职，可脱离 Vue 单独跑
- ✅ 插件系统有沙箱：Proxy 隔离 store 写入 + iframe sandbox，红线清晰
- ✅ 路由守卫：内置插件关闭时路由自动回主页，无死链
- ✅ 全局异常兜底：`app.config.errorHandler` 隔离组件错误不白屏
- ✅ 状态持久化可靠：IndexedDB + 本地降级 + 保存失败可感知 toast

#### 可微调

| 位置 | 问题 | 建议 | 优先级 |
|------|------|------|--------|
| `stores/app.js` | 单文件 600+ 行，聚合了所有业务逻辑 | 拆分为 taskSlice/noteSlice/ledgerSlice 等 composable store（Pinia Setup Store 天然支持） | P3 |
| `App.vue` | 单文件 640 行，聚合导航/搜索/右键/主题/FAB 等 20+ 全局功能 | 导航/FAB/右键菜单 各拆成 composable + 独立组件 | P3 |
| `services/PluginAPI.js:L100-L125` | 文档提到 `new Function(...)` 执行插件代码 | 即使有 Proxy 沙箱，`new Function` 仍是 eval 类 API。评估是否能用更安全的方案（如 `AsyncFunction` 沙箱 + CSP `unsafe-eval`），或至少确保 CSP 报告 | P3 |

---

### 3.3 安全 — P1

#### 做得好的
- ✅ **无 v-html/innerHTML 直接赋值**（grep 全项目命中 0 次）
- ✅ **无 console.log/debug 残留**（grep 命中 0 次）
- ✅ **无 TODO/FIXME/HACK 标记**（grep 命中 0 次）
- ✅ **XSS 手动防护**：MarkdownView.sanitize() 剥离 script/iframe/on*/javascript:
- ✅ **本地存储不硬编码密钥**：grep `localStorage.setItem.*(api|key|token)` 命中 0 次
- ✅ **插件沙箱**：Proxy 限制 store 写入；URL 插件走 iframe sandbox
- ✅ **保存失败可感知**：`reportSaveError()` 弹 toast，不静默丢数据

#### 问题

| 位置 | 风险 | 建议 | 优先级 |
|------|------|------|--------|
| `components/MarkdownView.vue:L17-L24` | **sanitize 不完整**：只删 script/iframe/on*/javascript:，没防 `<img src=x onerror=alert(1)>`、`<svg><script>`、事件 handler 变体如 `<div on\x00click>` | 引入轻量 DOMPurify（或手写更完整的 allowlist sanitize），约 15KB | **P1** |
| AI 中枢 | API Key 存入 IndexedDB 明文 | 1) 提示用户"密钥存于本地，换设备请重新配置"；2) 考虑导出备份时自动脱敏 | P2 |
| `services/PluginAPI.js` | 插件代码通过 `new Function` 执行 | 配合 CSP `script-src 'self'` 阻止内联脚本；或改用 `vm2` 等隔离方案（但增加依赖） | P2 |
| 无 CSP meta 标签 | 无 `Content-Security-Policy` 保护 | 在 index.html 添加基础 CSP（至少 frame-src / object-src / base-uri 限制） | P2 |

---

### 3.4 UI / 设计 — ★★★★★ 保持

#### 核心亮点
- **StarLight 微暖灰白主题**贯彻彻底：全局 CSS 变量锁死，组件不硬编码颜色；浅色/深色/auto 三模式切换丝滑
- **液态玻璃 (Haze) 质感**统一：毛玻璃 backdrop-filter + 弥散投影 + 物理悬停反馈（translateY + shadow）
- **光标聚光灯**：鼠标经过玻璃卡片自动生成 radial-gradient 光斑，交互细腻但不炫技
- **页面过渡**：CSS `out-in` 过渡 + HomeView 用 `page-none` 避免 KeepAlive 页抖一下
- **移动端自适应**：≥900px 侧边栏 / <900px 底部 Tab + 更多抽屉 + 右滑侧栏 + FAB 悬浮按钮
- **壁纸层**：透明度 + 模糊度 + 深浅色自动适配

#### 微调建议
| 位置 | 建议 | 优先级 |
|------|------|--------|
| App.vue:L94-98 手机底栏 | 仅 3 个 Tab（任务/画布/笔记），其他功能需进"更多"或右滑侧栏 | 考虑把高频页面（记账/相册）也加进底栏或「更多」按钮旁 | P3 |
| 设置页壁纸上传 | 无压缩/裁剪提示 | 大图直接 dataURL 存 IndexedDB，设置页加个"建议 ≤ 2MB"提示 | P3 |
| 右键菜单图标 | 部分图标语义不够直观（如"云"= Steam） | 优化图标映射或加 tooltips | P3 |

---

### 3.5 可访问性 (a11y) — P1 短板

#### 问题总览

| 检查项 | 状态 | 说明 |
|--------|------|------|
| `aria-*` 标签覆盖 | ❌ 不足 | 全项目 grep `aria-` 仅 App.vue 侧栏/弹窗/安装引导处有少量（约 10 处），CanvasCard/TaskNode/EmptyState 等组件缺失 |
| `role=` 使用 | ❌ 不足 | 同上 |
| 键盘导航 (Tab) | ❌ 未完整实现 | 画布工具栏、节点选择、右键菜单无键盘支持 |
| Skip Link | ❌ 缺失 | 无跳转到主内容的跳过链接 |
| 色彩对比度 | ⚠️ 待验证 | `--eo-ink-soft: #5E5E5E` on `--eo-bg: #FAF8F3` 约 4.2:1（AA 达标）；但 `--eo-ink-faint: #8F8B84` 约 2.8:1（AA 不达标） |
| 屏幕阅读器 | ❌ 无测试 | 无限画布是纯 SVG/canvas 渲染，屏幕阅读器无法理解节点语义 |
| Focus 样式 | ⚠️ 需检查 | 全局 `outline` 是否被隐去 |

#### 建议（按投入产出排序）

1. **P1 — aria-label 补充到核心交互**：
   - Canvas 工具栏按钮（选择/连线/新建节点/整理/脑图/画笔...）
   - 右键菜单弹层加 `role="menu"` / `role="menuitem"`
   - 卡片/节点加 `role="article"` / `aria-label`
   - 弹窗加 `role="dialog"` + `aria-modal="true"` + 焦点捕获

2. **P1 — skip link 加进 index.html**（1 行）:
   ```html
   <a href="#main" class="skip-link">跳转到主内容</a>
   ```

3. **P2 — 色彩对比度修正**：把 `--eo-ink-faint` 从 `#8F8B84` 加深到 `#6B6963`（对比度 ~4.5:1）

4. **P3 — 画布节点 keyboard 支持**：方向键平移、空格选中、Delete 删除，体验接近 Figma / Excalidraw

---

### 3.6 响应式 — P2 优化

#### 做得好的
- ✅ `useMediaQuery('(min-width: 900px)')` 桌面/移动端双模式切换
- ✅ `env(safe-area-inset-*)` 适配刘海屏/全面屏
- ✅ 移动端 FAB 自适应宽屏隐藏
- ✅ 右滑侧栏手势（>60px 横向位移，纵向漂移 <60px）

#### 问题

| 位置 | 问题 | 建议 | 优先级 |
|------|------|------|--------|
| 移动端 Bottom Nav | 3 个 Tab + 更多抽屉，导航层级深 | 考虑横向滑动或 4 Tab | P2 |
| HomeView home-shell | `bottom: calc(env(safe-area-inset-bottom, 0px) + 86px)` 固定 86px | 用 CSS 变量或动态计算，适配不同设备底部导航高度 | P3 |
| 数据中心 / 记账图表 | 窄屏下图表可能挤压 | Chart.js 开启 responsive + aspectRatio | P3 |
| 地图页 | 嵌入高德地图，移动端点击冲突 | 手势冲突检测 | P3 |

---

### 3.7 交互流畅度 — ★★★★☆ 基本满意

#### 做得好的
- ✅ 页切换 CSS `out-in` 过渡（不闪白、不透明态卡死）
- ✅ motion-v 做 FAB / 底部导航 弹簧动画
- ✅ HomeView KeepAlive 缓存（切走回来视口不变）
- ✅ 撤回/重做：会话内快照栈（最多 80 条），不落库不膨胀
- ✅ 全局 Esc 键：关弹窗 → 关搜索 → 广播 eo-esc → 二级页返回
- ✅ Ctrl/Cmd+K 全局搜索

#### 建议
| 位置 | 问题 | 建议 | 优先级 |
|------|------|------|--------|
| 画布新建节点 | 只有便利贴默认模板 | 加空白节点/图片/链接模板 | P3 |
| 任务编辑器 | 弹窗在底部（mobile）或中心（desktop） | 加 Enter 快速保存快捷键 | P3 |
| 成就解锁 toast | 右下角 6 秒自动消失 | 加 hover 暂停 + 点击跳转详情 | P3 |

---

## 四、Bug / 异常记录

### P0 (阻塞) — 无

### P1 (功能异常)

| 序号 | 问题 | 影响 | 位置 |
|------|------|------|------|
| 1 | MarkdownView.sanitize() 不防 `<img onerror>` 等 XSS 变体 | 用户输入恶意 Markdown 可执行脚本 | `components/MarkdownView.vue:L17-L24` |

### P2 (体验降级)

| 序号 | 问题 | 位置 |
|------|------|------|
| 1 | pdf.js 1.7MB 首屏强制加载（即使不开 PDF） | `dist/assets/pdf*` + `vite.config.js` |
| 2 | 移动端导航 3 Tab + 更多抽屉，层级深 | `App.vue:L94-L125` |
| 3 | AI Key 明文存 IndexedDB | `lib/storage.js` |

### P3 (微调)

| 序号 | 问题 | 位置 |
|------|------|------|
| 1 | `--eo-ink-faint: #8F8B84` 对比度不够 | `styles/main.css:50` |
| 2 | VirtualList 只支持固定 itemHeight | `components/VirtualList.vue` |
| 3 | `HomeView.js` 320KB 偏大 | `space/` 模块可拆 |

---

## 五、建议优先级汇总

| 优先级 | 数量 | 关键项 | 预计改动量 |
|--------|------|--------|-----------|
| **P0** | 0 | — | — |
| **P1** | 4 | XSS 防护补全、pdf.js 懒加载、首屏 chunk 优化、a11y aria-label | ~200 行代码 |
| **P2** | 5 | AI Key 脱敏提示、CSP meta、HomeView 拆 chunk、移动端导航优化、色彩对比度 | ~150 行代码 |
| **P3** | 8 | Store 拆分、App.vue 拆分、VirtualList 增强、画布键盘导航、成就 toast 增强 | 架构级，建议独立分支 |

---

## 六、代码质量亮点

这份代码有几个**让人印象深刻**的点，值得保持：

1. **🚫 零 console / TODO / innerHTML** — 在开源项目里很少见，说明有严格的代码审查流程
2. **持久化层设计** — IndexedDB + blob 拆分 + 串行化保存链 + 降级保护 + 保存失败可感知，是教科书级别的前端存储实现
3. **画布引擎边界** — `space/core/` 里 quadtree / renderer / camera / workspace 清晰拆分，可脱离 Vue 单独运行
4. **插件沙箱** — Proxy 只读隔离 + iframe sandbox + 权限声明，安全模型完整
5. **全局异常隔离** — `app.config.errorHandler` + `window.__errs` + 组件级 Error Boundary 兜底，杜绝白屏
6. **CSS 变量主题锁死** — 组件不硬编码颜色，主题色改动只需改 `:root` 和 `[data-theme='dark']` 两个块

---

## 七、改进路线图建议

```
短期 (1-2 天)     中期 (1 周)       长期 (v4)
┌─────────────┐  ┌─────────────┐  ┌─────────────┐
│ P1 修复     │  │ P2 优化     │  │ P3 重构     │
│ • sanitize  │  │ • AI Key    │  │ • Store     │
│ • pdf lazy  │  │ • CSP meta  │  │ • App.vue   │
│ • a11y aria │  │ • 导航优化  │  │ • 画布键盘  │
│ • skip link │  │ • 对比度    │  │ • Layout    │
└─────────────┘  └─────────────┘  └─────────────┘
```

---

*报告生成完毕。所有建议基于 v3.0.1 本地构建的实际代码走查 + 运行时体验。*
