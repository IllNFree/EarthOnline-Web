# EarthOnline-Web v3.1.2 工作交接

- 交接时间：2026-12-02
- 工作区：`D:\AI\workspace\earthonline\EarthOnline-Web\`
- 分支：`main`（**本地有未提交改动，未执行 git push**）
- 当前预览：`http://localhost:4190/`（需常驻 node/vite preview，见"运行信息"）
- 线上现状：GitHub Pages 仍是 **v3.0.1（2026-11-08 构建）**，本轮改动尚未发布。

---

## 一、本轮用户诉求与落地状态

| # | 用户诉求 | 状态 | 落点 |
|---|---|---|---|
| 1 | Todo 不能正常创建 | 完成 | `src/views/Tasks.vue`：去掉 VirtualList，改直接 `v-for` + `.todo-list` 滚动 |
| 2 | 主页也能整理卡片 | 完成 | `SpaceWorkspace.tidyCurrentSpace()` → `layoutDashboard(ws,{force:true})` |
| 3 | 模板按 B 站参考强化，尽量复刻、UI 一模一样 | 完成（三轮演进） | 见下节 |
| 4 | 组不能缩放大小、缩放怪怪的 | 完成 | 统一 `groupRect` + 四角手柄 + 18px 堆叠锚点不变量 |
| 5 | 脑图布局"有什么用" | 曾隐藏，后按用户澄清**恢复** | 工具条 + Inspector 区块全空间可见 |
| 6 | 返回按钮遮挡内容 | 完成 | 删浮动返回按钮，改顶栏面包屑（与其他空间一致） |
| 7 | 符合地球Online 主题 + 空状态引导 | 完成 | 三整页改用 `--eo-*` + `MACARON_PALETTE` + `EmptyState` |

### 模板复刻三轮演进（重要脉络）
1. **结构级卡片**：`SPACE_TEMPLATES.nodes` 铺多个 `templateBoard` 面板卡（旧存档仍存在）。
2. **专用看板**：`CanvasPanelNode` 的 `templateBoard` 分支 → `TemplateBoardNode.vue`。
3. **高保真整页（现行）**：`viewMode` 字段切整页，直接渲染 `BookshelfFull / MediaFull / TravelFull`，无卡片壳、无浮动返回。
   - `applySpaceTemplate()` 现在**只设 viewMode、不铺卡**。
   - `Workspace.load()` 加迁移：旧存档中带 `templateBoard` 面板的空间自动补 `viewMode`，避免"原来的媒体库没变化"。

---

## 二、改动文件清单

### 新增
- `src/components/template/BookshelfFull.vue` — 书架整页（EO 暖白、顶部标签+筛选、书卡封面墙、空状态引导）
- `src/components/template/MediaFull.vue` — 媒体库整页（统计栏/分类/最近加入/待体验/正在进行 + 引导）
- `src/components/template/TravelFull.vue` — 旅行整页（行程/目的地/笔记/预算/照片 + 引导）
- `src/components/TemplateBoardNode.vue` — 画布内旧模板面板看板（结构级方案遗留，仍被 `CanvasPanelNode` 用）

### 修改（17 个）
- 核心：`src/space/core/workspace.js`（viewMode/模板/迁移）、`src/space/core/renderer.js`（组手柄）、`src/space/core/layouts.js`
- 空间：`src/space/SpaceWorkspace.vue`（dedicatedMode/顶栏/去浮动按钮）、`src/space/components/SpaceCanvas.vue`（组缩放）、`SpaceInspector.vue`、`SpaceToolRail.vue`
- 组件：`src/components/CanvasPanelNode.vue`（title prop + templateBoard 分支 + 空值保护）、`EntityNode.vue`、`CanvasDrawLayer.vue`
- 页面：`src/views/Tasks.vue`（主改）、`Album.vue`、`Map.vue`、`Stats.vue`、`WhiteboardHome.vue`、`src/lib/map.js`、`index.html`

### QA 脚本（均在 `qa/`，`.gitignore` 第 28 行，不随仓库分发）
- 新增/重写：`v312_fullpage.mjs`（整页 + 顶栏面包屑）、`v312_template_deep.mjs`
- 更新：`v311_template_visual.mjs`、`v311_group_resize_unit.mjs`（脑图布局断言反转）、`v311_todo_create.mjs`、`all_cards_fit.mjs`、`default_view_qa.mjs`（均支持 `EO_URL` 覆盖端口）

---

## 三、验证状态（最后一次全量：2026-12-01，4190 端口）

| 脚本 | 结果 |
|---|---|
| `v312_fullpage.mjs` | 10 PASS / 0 FAIL |
| `v312_template_deep.mjs` | 7 PASS / 0 FAIL |
| `v311_template_visual.mjs` | 10 PASS / 0 FAIL |
| `v311_todo_create.mjs` | 2 PASS / 0 FAIL |
| `v311_group_resize_unit.mjs` | 7 PASS / 0 FAIL |
| `v31_smoke.mjs` | 6 PASS / 0 FAIL |
| `v31_template_unit.mjs` | 10 PASS / 0 FAIL |
| `v31_entity_unit.mjs` | 7 PASS / 0 FAIL |
| `v31_export_unit.mjs` | 6 PASS / 0 FAIL |
| `v31_tags_unit.mjs` | 14 PASS / 0 FAIL |
| `v31_calendar_unit.mjs` | 6 PASS / 0 FAIL |
| `all_cards_fit.mjs` | 溢出卡片 0 / 0 |

- `npm run build`：通过（PWA 72 entries）。
- 浏览器实测：顶栏面包屑 `地球Online › 媒体库` 可点击返回画布；无 pageerror。
- 无 lint 脚本（package.json 未提供），以构建通过代替。

---

## 四、遗留问题分级

- **P0**：无。
- **P1**：无。
- **P2**：
  - 本轮改动**全部未提交**，线上仍是 v3.0.1。交接后需明确"提交/发布"指令（按用户规则，发布部署必须用户明确要求）。
  - 用户最初贴的 5 张参考图在当前会话不可见（本地只剩两张 EarthOnline 自身截图），目前复刻是按已确认 UI 特征实现，**未做像素级对照**；若需"一模一样"要请用户重新提供截图。
- **P3**：
  - `qa/default_view_qa.mjs` 是 v2.5.0 遗留脚本，选择器 `.wb-viewport` 等已废弃，跑它会报 `getBoundingClientRect` 空引用；与本次改动无关，需要时重写。
  - 预览进程会被环境周期性回收，重启命令见下。

---

## 五、运行与复验信息（交接必读）

```powershell
cd "D:\AI\workspace\earthonline\EarthOnline-Web"

# 构建
npm run build

# 起预览（每次换端口避开 Service Worker 缓存；当前 4190）
Start-Process -FilePath "node" -ArgumentList "node_modules/vite/bin/vite.js","preview","--port","4190","--strictPort" -WorkingDirectory "D:\AI\workspace\earthonline\EarthOnline-Web" -PassThru -WindowStyle Hidden

# 全量回归
$env:EO_URL='http://localhost:4190/'
node qa/v312_fullpage.mjs
node qa/v312_template_deep.mjs
node qa/v311_group_resize_unit.mjs
```

**踩坑备忘**
- Service Worker 缓存致新构建不更新 ⇒ **换端口**（4174→4190 已用过），QA 里 `setCacheEnabled(false)` + 全新 `userDataDir`。
- QA 脚本统一用 `EO_URL` 环境变量指定端口，不要改脚本内默认值。
- 浏览器自动化：puppeteer-core + Edge `C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe`，`headless:'new'`。
- `vite.config.js` 的 `emptyOutDir:false` ⇒ 正式发版前先清空 `dist/` 再 build。
- Favicon 双目录 `icons/` + `public/icons/` 需同步。
- 预览只保留一个 vite preview，重启时按端口精确 kill，勿误杀其他 node 进程。

---

## 六、下一步建议（待用户确认）

1. **提交**：`git add -A && git commit`（用户明确要求才做；不 push）。
2. **发布**：需用户明确指令，且先清 `dist/` 重建、换端口复验、再走 GitHub Pages 流程。
3. **像素级复刻**：请用户重发 5 张参考图，逐张对照微调间距/配色/卡片比例。
4. **重写 `default_view_qa.mjs`**（可选，P3）。
