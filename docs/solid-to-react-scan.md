# Solid → React 迁移扫描清单

扫描日期：2026-11-29（复核版，基线 `4f3b027e63`）。范围：全仓移除 solid，技术栈切换 React；`packages/tui` 整包删除（本项目只做 Electron 桌面客户端）。
计数口径说明：**调用数** = `grep -o "\bapi("`；**出现数** = 全字匹配（含 import/类型/注释），两者含义不同，此前文档混用过。

## 〇、与 11-27 首扫的差异（本次重扫结论）

- 首扫的 789 文件 → 现 **781**（-8），总体规模判断不变，估算无需上调。
- master 新合入的 subsystem/context（185 文件 +10,625 行）**几乎不增加迁移面**：
  - 新增 `packages/context`（L1–L8 分层引擎，20 文件）——**0 solid 引用，纯逻辑，不需要迁移**；仅被 core 依赖。
  - solid 增量全部落在已有迁移批次内：`gui-plugins/src/context` +1,526 行（`tab.tsx` 1,320→1,537、新增 `assembly.tsx` 900、`compaction-chart.tsx` 173、`treemap.ts` 127——treemap 手写 SVG，迁移时可平移）；`app/src/session` 新增 `route-view-cache.tsx`（80 行，Solid 组件）。
  - `packages/tui` 在这批合并里**一行未动**，S1 删除逻辑完全复用。
  - aix/client/ui 的 SDK 面无 solid 相关新增，D4 决策不受影响。
- 首扫若干 API 计数偏高（全字匹配混入 import/注释），本版已按调用口径修正，见下表。

## 一、总规模

| 类别 | 数量 |
|---|---|
| 待改源码文件（非 tui，引用 solid 生态） | **781** |
| 其中 TSX | ~600 |
| 待改非源码文件（package.json / tsconfig / vite / 文档 / 脚本） | ~50 + `bun.lock` + `patches/` |
| 整包删除 | `packages/tui`（511 个 ts/tsx 文件 / 115,615 行） |
| 整包新增（零 solid，不用迁） | `packages/context` |

### 按包分布（待改源码文件）

| 包 | 文件数 | 说明 |
|---|---|---|
| app | 454 | 大头，~110K 行；含新增 `route-view-cache.tsx` |
| ui | 110 | 组件库，被 app/session-ui/gui-plugins 依赖 |
| gui-plugins | 78 | 含本轮大幅扩充的 context 面板（+1,526 行） |
| session-ui | 70 | 含 SSR markdown 渲染（`isServer`） |
| stories | 15 | storybook 框架 |
| aix | 14 | 插件 SDK，含 `src/tui/` 目录（随 tui 删） |
| web | 12 | PWA 入口 |
| client | 11 | `src/solid/` 导出子路径（`@aicraft/client/solid`） |
| cli | 11 | tui 引用点（25 处 import）+ 自身 opentui 打包脚本 |
| desktop | 9 | main 进程插件模块测试引用 solid |

## 二、Solid API 使用量（非 tui）

### 响应式核心 → React hooks / 状态库

| API | 调用数 / 文件数 | React 对应 |
|---|---|---|
| createMemo | 1,246 / 285 文件 | useMemo / 派生状态（需逐处评估失效依赖） |
| createSignal | 769 | useState / useSyncExternalStore |
| onCleanup | 448 / 259 文件 | useEffect cleanup |
| createEffect | 580 | useEffect（细粒度→依赖数组，语义差异最大点） |
| createStore | 160 调用 / 233 文件（出现 570，含类型引用） | 选型见 PLAN D1；produce 46/25 文件、reconcile 37/24 文件、unwrap 16/13 文件 |
| createRoot | 284 | 无直接对应，多为 disposable 模式改写 |
| untrack | 285 | 移除 |
| batch | 79 / 50 文件 | 移除或换 flushSync/自动批处理 |
| onMount | 275 | useEffect |
| createResource | 83 | 换 @tanstack/react-query |
| createComponent | 78 | 直接 JSX |
| onError | 71 | ErrorBoundary |
| cache | 37 / 74 文件 | 无直接对应，多为 memo/Map 改写 |
| Accessor 类型 | 381 处 | 函数调用 `foo()` → 值 `foo`，机械但量大 |
| JSX.Element 类型 | 350 处 | React.JSX.Element / ReactNode |

### JSX 控制流组件

| 组件 | 次数 | React 对应 |
|---|---|---|
| `<Show>` | 1,660 | 三元 / && |
| `<Match>` / `<Switch>` | 200 / 82 | 条件链 |
| `<For>` | 358 | map + key |
| `on:*` 事件属性 | ~2,490 | onClick 等 |
| `<Key>` (solid-primitives/keyed) | 65 | key 强制重挂载 |
| `<Dynamic>` | 25 | 组件变量 |
| `<Portal>` | 23 | createPortal |
| `<Index>` | 16 | map |
| `use:` 自定义指令 | 85 | 无对应，需改 hook/组件封装 ⚠️ |
| `ref=` | 397 | useRef callback |

### solid-js/web 特殊入口（55 文件）

- `render` / `createComponent`：入口 + 全部测试 fixture（~20 处）→ ReactDOM `createRoot`
- `spread`（ui/overlays/tooltip）：指令运行时，需手写合并 props
- `insert`（app/components-lab）：手动 DOM 插入，需重写
- `isServer`（session-ui/markdown.tsx）：SSR 分支，React 换 `renderToStaticMarkup` 路线 ⚠️

## 三、生态依赖替换表

| 现依赖 | 文件数 | 替换为 |
|---|---|---|
| @solid-primitives/* | 100 | 逐个换：event-listener/resize-observer/media/storage → React 等价 hook 或社区库 |
| @solidjs/router | 52 | react-router（路由结构重做，含 test-browser 里 router cleanup 测试） |
| @tanstack/solid-query | 39 | @tanstack/react-query（API 基本同构，机械替换） |
| @kobalte/core | 34 | 换 @radix-ui / react-aria 或自研 ⚠️（行为重写，非语法翻译） |
| @solidjs/meta | 6 | react-helmet 或 desktop 场景直接删 |
| @tanstack/solid-virtual | 4 | @tanstack/react-virtual |
| @dnd-kit | 4 | @dnd-kit/react |
| @sentry/solid | 4 | @sentry/react |
| solid-sonner | 1 | sonner |
| @aicraft/client/solid | client 11 文件 + 宿主引用 | 新建 `@aicraft/client/react` 导出 |

## 四、构建 / 配置 / 基建改动点

- `package.json`（root）：catalog 中 solid-js、@opentui/*、vite-plugin-solid、@solidjs/*、@tanstack/solid-* 全部移除；新增 react、react-dom、vite react 插件、react-router 等
- `patches/solid-js@1.9.17.patch`：删除（注意 patch 里修的问题 React 侧是否需要另行处理）
- `patches/@corvu%2Fdrawer@0.2.4.patch`、`@dnd-kit%2Fdom` patch：随依赖替换处理
- tsconfig `jsxImportSource: solid-js`：app / desktop / gui-plugins / session-ui / stories / ui / web 共 7 处 → `react`；cli / tui 的 `@opentui/solid` 随删除消失
- vite 配置：`packages/ui/vite.config.ts`、`packages/app/vite.js`、`packages/stories/vite.config.ts`（含 dedupe 列表）、`packages/app/e2e/reproduction/timeline-suspense/vite.config.ts`、`packages/cli/vite.node.config.ts`、`packages/aix/src/gui/vite.ts` → 换 `@vitejs/plugin-react`
- `.oxlintrc.json`：solid 规则块（`createEffect`/`createRenderEffect`/`createComputed` 禁令，2 处）
- `turbo.json`：`@aicraft/tui#typecheck:tsc` 等 tui 任务
- root scripts：`dev:live` / `dev:vite:live` 的 `AICRAFT_TUI_CHANNEL`、`upgrade-opentui` 脚本
- `bunfig.toml` / `packages/app/package.json` 测试脚本：`--conditions=solid`、`--preload ../ui/test/solid-jsx.ts`（该 preload 文件本身删除，换成 React 测试基建）
- 测试基建：component-tests / test-browser / e2e 中 63+ 个含 solid 的文件；`packages/desktop/src/main/plugin/module.test.ts` 断言 vite-plugin-solid 产物格式，需重写为 React 插件产物断言

## 五、插件宿主共享机制（架构级，风险最高）⚠️

- `packages/app/src/runtime/plugin/module.ts`：宿主向插件共享 `solid-js` / `solid-js/web` / `solid-js/store` / `@aicraft/client/solid` 单例 → 换成 react / react-dom / client/react
- `packages/aix/src/gui/modules.ts`：插件 SDK 声明外部共享模块同名清单 → 同步改，**这是对外插件 API 的 breaking change**，aix 版本号与迁移公告要跟上
- `packages/aix/src/gui/reactive.ts`：`createKeyed`（150 处消费）/`createLatest`/`createVisitState` 是 SDK 公开原语，返回 `Accessor`
- gui-plugins 78 文件是"自家插件"，同时充当宿主机制的验证样本
- `packages/aix/src/host.ts` / `bundle.ts`：`tui` entry kind 解析随 TUI 删除

## 六、TUI 删除的连带改动点

- 整删 `packages/tui`（本轮 master 合并未触碰，结论与首扫一致）
- `packages/cli`（唯一 `@aicraft/tui` 依赖方，25 处引用）：
  - **先搬迁**的共享逻辑：`tui/mini/tool`（撑 `run` 非交互 + `acp/tool.ts`）、`tui/config`、`tui/config/v1`+`keybind`、`tui/plugin/discovery`、`tui/model-preference`、`tui/util/form`
  - 删除项：`src/commands/handlers/default.ts` 的 `run`、`src/ui/timeline.tsx`、`dev/*`、`test/import-boundaries.test.ts`
- `packages/theme`：`src/tui/`（11 文件）、exports `./tui`、`@opentui/core` 依赖
- `packages/aix`：`src/tui/`（4 文件）、`./tui` exports、host/bundle 的 tui entry
- 孤儿：`merman`/`latex` 只被 tui 依赖 → 随删；`simulation` 保留（server 依赖），只删其中 opentui 适配
- root：catalog @opentui/*、`script/upgrade-opentui.ts`、turbo tui 任务、`AICRAFT_TUI_CHANNEL`

## 七、app / gui-plugins 内最大单文件（重点评审对象）

| 文件 | 行数 |
|---|---|
| app/src/composer/editor/editor.tsx | 1,933 |
| app/src/providers/connect/dialog.tsx | 1,818 |
| gui-plugins/src/context/tab.tsx | 1,537（本轮 +217） |
| app/src/session/requests/session-question-dock-experimental.tsx | 1,575 |
| app/src/shell/replica/sidebar.tsx | 1,538 |
| gui-plugins/src/context/assembly.tsx | 900（本轮新增） |
| app/src/runtime/plugin/host-apis.tsx | 1,224 |
| app/src/home/sessions/view.tsx | 1,215 |
| app/src/shell/titlebar/inbox.tsx | 1,186 |
| app/src/runtime/plugin/host.tsx | 1,078 |

## 八、建议执行顺序（成本最优）

详见根目录 `PLAN.md`（阶段 0–5，含决策门 D1–D7 与批次规范）。摘要：

1. **S0 — 基线与工具**：基线冻结 + codemod 脚手架。
2. **S1 — 删 TUI**：先搬 6 个共享逻辑模块，再整删 tui + cli/theme/aix 连带 + 孤儿包。
3. **S2 — React 地基**：依赖/构建/状态层基建/路由/无头基座/插件 SDK 契约设计/双栈桥。
4. **S3 — 自底向上迁移**：ui → session-ui → client(react 导出) → app（先 131 个 `.ts` 状态层，再视图）→ gui-plugins（含扩充后的 context 面板）→ web/stories/desktop。
5. **S4 — 插件宿主切换**：shared module 单例 + SDK breaking 落地 + 生命周期/Suspense 规则重写。
6. **S5 — 清尾治理**：patches/docs/死条目/全量验证。

每个阶段内按包分小批（10–20 文件/批），每批独立 session 控制上下文重发成本。
