# Solid → React 架构更换计划

工作区：`/Users/ekko/.local/share/aicraft/worktree/2fd683/react`，分支 `solid-to-react`，基线 `4f3b027e63`（= `origin/master`，已含 subsystem/context 合并）。
本轮合并对迁移面的影响：新增 `packages/context` 为**零 Solid 纯逻辑包（不用迁）**；solid 增量全部落在既有批次内（gui-plugins context 面板 +1,526 行、app session 新增 `route-view-cache.tsx`）；`packages/tui` 未被触碰，S1 结论不变。
改动面明细见 `docs/solid-to-react-scan.md`。本文件是唯一执行入口：按阶段推进，每阶段有明确退出门禁，门禁不过不进下一阶段。

## 目标与验收标准

**目标**：全仓移除 `solid-js` 及其生态依赖，UI 层改用 React；同时整删 `packages/tui`，产品栈收敛为 Electron 桌面客户端。

**验收标准（全部满足才算完成）**：

1. `grep -r "solid" packages --include="*.ts*" | grep -v node_modules` 结果为空（`tui` 已删）。
2. `package.json` catalog 中无 `solid-js`、`@solidjs/*`、`@solid-primitives/*`、`@tanstack/solid-*`、`vite-plugin-solid`、`@opentui/*`、`solid-sonner`、`solid-list`、`@kobalte/core`、`@corvu/*`。
3. `patches/` 下无 `solid-js*`、`@corvu*`、`@dnd-kit*` 相关补丁。
4. 所有包 `jsxImportSource` 为 `react`；`bun run check` 全绿。
5. `bun run dev:desktop` 启动正常；`packages/app/e2e/regression/` keeper 套件全绿。
6. 第三方 `./gui-experimental` 插件 bundle 在新宿主下可加载（`packages/app/component-tests/plugin-*.spec.ts` 全绿，含 graph matrix 逐个禁用矩阵）。
7. `docs/standard/design/` 规范与 `packages/app/AGENTS.md`、`packages/gui-plugins/AGENTS.md` 的 Solid 章节改写为 React 等价约束。

**非目标**：不做视觉改版、不改协议与事件模型、不动 `packages/core` / `protocol` / `server` 的业务逻辑（它们不含 Solid）、不新增 TUI 功能（TUI 直接下线）。

---

## 决策门：开工前必须拍板的 7 件事

这些决定会贯穿全部阶段，中途改代价极大。每项给出推荐项。

| # | 决策 | 选项 | 推荐 | 影响面 |
|---|---|---|---|---|
| D1 | 状态管理方案（替代 `createStore` 160 调用 / 233 文件，含 `produce` 46/25 文件、`reconcile` 37/24 文件、`unwrap` 16/13 文件） | zustand+immer / Jotai / Redux Toolkit / Context+useReducer | **zustand + immer**：`produce` 语义直接对应 immer；`reconcile`（服务端快照覆盖本地）用 `store.set` 显式替换；订阅粒度靠 zustand selector + `useShallow` | 全仓；app 里 131 个非组件 `.ts` 逻辑文件全在此列 |
| D2 | 路由（`@solidjs/router` 52 文件） | react-router v7 data / library 模式 / TanStack Router | **react-router v7 library 模式**：改动最小，保留现有嵌套路由与 `params` 读取方式；`solid-router-cleanup.test.ts` 的清理语义要重做 | app、web |
| D3 | 无头组件基座（`@kobalte/core` 34 文件、`@corvu/drawer` 2 文件、`Accordion`/`Popover`/`Select` 等自建封装） | Radix UI / React Aria / 自研 | **Radix UI**：与现有 `ui` 包的封装层次最接近，`Popover.Trigger as={IconButton}` 这类 polymorphism 有 `asChild` 对应 | ui、app、gui-plugins |
| D4 | 插件 SDK 契约（`@aicraft/aix/gui` 公开签名含 `Accessor`、`JSX`、`Store` 类型；`createKeyed` 150、`createLatest` 14、`createVisitState` 6 处消费） | A. 改成 React 形状（breaking）／B. 框架中立化（`Live<T>` 用 `subscribe()` 表示）／C. 保留 Solid 兼容层 | **B 中立化 + 提供 React adapter**：`ctx.use(token)` 返回可订阅对象而非 `Accessor`，`createKeyed` 变成 hook `useKeyed`；aix 主版本 +1，迁移公告 + codemod | aix（发布 API）、gui-plugins、第三方插件 |
| D5 | SSR Markdown（`session-ui/markdown.tsx` 用 `isServer` + `render`） | `renderToStaticMarkup` / 客户端渲染 / 预编译 | **`renderToStaticMarkup`**：保持现有"服务端出 HTML 字符串、客户端 hydrate 外层"的结构，改动局部 | session-ui |
| D6 | cli 是否保留 | A. 保留，只服务 `run` / `acp` / server 管理（删交互模式）／B. 一并瘦身 | **A 保留**：`run` 非交互与 ACP 路径有真实用户，且它们依赖住在 tui 里的工具输出逻辑（见 S1.1） | cli |
| D7 | 迁移策略 | A. 逐包整体重写／B. Solid 与 React 双栈共存过渡（vite 分包 + 边界桥接） | **B 双栈共存**：`ui` 包先出 React 版本，`app` 分区滚动切换，避免一次性大爆炸；代价是中间态需维护 `solid↔react` 边界桥，且必须锁死"同一棵树内不混用" | 全仓；决定 S2/S3 能否并行 |

> D7 选 B 时，额外成本约 +¥40（桥接层与双栈测试），但能把"全仓不可编译"的窗口从数月压到零。选 A 则必须接受中间数周 `bun run check` 红。

---

## 阶段 0 — 基线冻结与工具准备

目的：把"改动前是可用的"钉死，并准备好批量改写工具，避免每个批次手工重复。

- [ ] 0.1 记录基线：`bun install`（已完成）、`bun run check`、`bun run dev:desktop` 冒烟、`e2e/regression` 全量跑通，结果与失败项写入 `docs/react-migration/00-baseline.md`。**已知红的项目先标记为 baseline-failing，后续不追究。**
- [ ] 0.2 建立进度台账 `docs/react-migration/progress.md`：按包/目录列批次，每批一行记录 commit、验证结果、遗留问题。
- [ ] 0.3 写 codemod 脚手架 `script/react-codemod/`（基于 ast-grep，仓库已有 `@ast-grep/cli`）：
  - `solid-imports`：`solid-js` / `solid-js/store` / `solid-js/web` import 重写为 React/D1 选定库
  - `accessor-call`：`Accessor<T>` → 值；`foo()` → `foo`（需人工复核清单，不能盲改：函数调用与 accessor 调用在 AST 上同形）
  - `show-for`：`<Show when={x}>` → `{x && ...}` / `<For each={xs}>` → `xs.map()`
  - `classList`：`classList={{a: cond}}` → `clsx(...)`（新增 `clsx` 依赖）
  - `on-event`：`on:click` / `onClick` 归一
- [ ] 0.4 定义批次模板：一批 = 10–20 个文件、同一目录、可独立 typecheck；批次说明固定为"输入文件清单 / 涉及 API / 目标形态 / 验证命令"。
- [ ] 0.5 在 CI 或本地脚本加"Solid 残留计数"门禁：`script/react-codemod/count-solid.ts`，输出剩余文件数，逐批必须单调下降。

**退出门禁**：基线报告落盘；codemod 在 `ui` 包 3 个样本文件上跑通且 diff 可人工接受；进度台账建立。

---

## 阶段 1 — TUI 下线

目的：先删掉 115K 行最硬的 Solid 依赖，同时把 cli 真正需要的逻辑从 tui 里搬出来。**顺序不能颠倒：先搬迁，后删除。**

### 1.1 逻辑搬迁（tui → 中立包）

从 tui 迁出、落到 `packages/util`（或 `packages/core`，按现有分层规则：Schema→Core/Protocol→Server）：

- [ ] `tui/mini/tool` → `@aicraft/util/tool-output`（或 core）：`toolInlineInfo`、`nonEmptyToolContent`、`toolOutputText`、`MiniToolPart`、`readDisplayText`。**这是 cli 非交互路径的运行时依赖**：`cli/src/run/run.ts`、`run/noninteractive.ts`、`acp/tool.ts`。搬完后 tui 反向 import 它，删除时不留悬挂。
- [ ] `tui/config` → 抽出与终端无关的配置 schema + `resolve`：`cli/src/config/schema.ts`、`cli/src/commands/handlers/mini.ts` 消费。
- [ ] `tui/config/v1` + `tui/config/keybind` → 抽出 `TuiConfigV1`、`TuiKeybind`、`Definitions`：`cli/src/config/migrate.ts` 消费。**注意这是用户配置迁移，字段可读性必须保留**（AGENTS.md：never drop user data）。
- [ ] `tui/plugin/discovery` → `@aicraft/util/plugin-discovery`：`discoverPluginTargets`、`localPluginDirectories`、`localSource`；`cli/src/commands/handlers/plugin/list.ts` 消费。
- [ ] `tui/model-preference` → `createModelPreferenceRepository` 落 `util`/`core`；`cli/src/mini-host.ts` 消费。
- [ ] `tui/util/form` → `formValidateValue` 落 `util`；`cli/src/commands/handlers/auth/form.ts` 消费。
- [ ] 以上搬迁**只搬纯逻辑，不搬任何 `@opentui` / `solid` 类型**。搬完立刻跑 `cli` 的 `bun typecheck` + `bun test`。

### 1.2 删除

- [ ] 整删 `packages/tui`。
- [ ] `packages/cli`：删 `src/commands/handlers/default.ts` 的 `run` 调用与交互模式注册（D6 选 A：保留命令但改为提示使用客户端，或直接移除 `default` handler——按产品决定）；删 `src/ui/timeline.tsx`、`src/services/update-preflight.tsx` 里的 `spinner-renderable` / `SPINNER_FRAMES` / `logo` 依赖，改为纯文本输出；删 `src/mini.ts`、`src/mini-host.ts` 中 `MiniFrontendInput` 与 `openEditor` 动态 import；删 `dev/vite.ts`、`dev/tui.ts`、`dev/host.d.ts`、`dev/error-overlay.tsx`、`vite.node.config.ts`、`script/build.ts`、`script/node-assets.ts` 中的 `@opentui` / tui 打包路径；删 `test/import-boundaries.test.ts`（整个文件是 tui 打包边界断言）与 `test/vite-route.test.tsx` 的 opentui 断言。
- [ ] `packages/theme`：删 `src/tui/`（11 文件）、`package.json` 的 `./tui` 与 `./tui/v1` exports、`@opentui/core` 依赖。
- [ ] `packages/aix`：删 `src/tui/`（4 文件）与 `./tui` exports；`src/host.ts`、`src/bundle.ts` 移除 `tui` entry kind 解析（`findEntry(input, entry.tui, "tui")`、`tui: ["tui/index","tui"]`）；`src/gui/host.ts` 移除 `MountedPlugin.tui` 字段——**这是对外 SDK breaking，走 D4 的版本策略**。
- [ ] 孤儿清理：`packages/merman`、`packages/latex` 只被 tui 依赖 → 整删或摘除其 `@opentui` 适配层（merman 32 处、latex 3 处）；`packages/simulation` 仍被 `server` 依赖，**保留包、只删其中 `@opentui` 适配（7 处）**。
- [ ] root `package.json`：删 catalog 的 `@opentui/{core,keymap,solid}`、`AICRAFT_TUI_CHANNEL` 相关 scripts（`dev:live`、`dev:vite:live`）、`upgrade-opentui` script 与 `script/upgrade-opentui.ts`。
- [ ] `turbo.json`：删 `@aicraft/tui#typecheck:tsc` 及其余 tui 任务。
- [ ] `docs/`、`skills/`、`specs/`、`plugins/` 中 TUI 相关描述与测试引用清理（约 90 个非源码文件里的一部分）。

### 1.3 验证

- [ ] `bun install`（lockfile 收敛）、`bun run check` 全绿、`bun run dev:desktop` 冒烟。
- [ ] `aicraft run` 非交互 + ACP 路径手测：确认 1.1 搬迁没破坏工具输出提取。
- [ ] `cli` 配置迁移测试：老 `TuiConfigV1` 配置文件仍能读并迁移。

**退出门禁**：`grep -r "@aicraft/tui\|@opentui" packages` 为空；`bun run check` 绿；剩余 Solid 文件数从 ~1,290 降到 781。

---

## 阶段 2 — React 地基

目的：把"能安全写 React"的前提全部铺好，不碰业务 UI。

- [ ] 2.1 依赖：catalog 加 `react`、`react-dom`、`@types/react`、`@types/react-dom`、`@vitejs/plugin-react`、`clsx`、D1/D2/D3 选定库（`zustand`+`immer`、`react-router`、`@radix-ui/*`）；`@tanstack/react-query`、`react-virtual`、`@dnd-kit/react`、`@sentry/react`、`sonner`。
- [ ] 2.2 构建：`packages/ui/vite.config.ts`、`packages/app/vite.js`、`packages/stories/vite.config.ts`（含 `dedupe` 列表）、`packages/app/e2e/reproduction/timeline-suspense/vite.config.ts`、`packages/aix/src/gui/vite.ts` 从 `vite-plugin-solid` 换 `@vitejs/plugin-react`。**注意**：`vite-plugin-solid` 的模板编译产物形态被 `desktop/src/main/plugin/module.test.ts` 断言，2.6 一起改。
- [ ] 2.3 tsconfig：7 个包的 `jsxImportSource: "solid-js"` → `"react"`（app、desktop、gui-plugins、session-ui、stories、ui、web）；开 `jsx: "react-jsx"`；`types` 加 react。
- [ ] 2.4 lint：`.oxlintrc.json` 移除 solid 规则块（L81/L98 的 `createEffect`/`createRenderEffect`/`createComputed` 禁令），换 React 等价规则（`react-hooks/exhaustive-deps`、`react-hooks/rules-of-hooks`、禁 `forwardRef` 滥用等）。**这一步要同步改写 `gui-plugins/AGENTS.md` 的 Solid 章节**，否则规则与文档互相打脸。
- [ ] 2.5 状态层基建（D1）：定义 store 工厂，覆盖三个真实语义——`produce`（immer 直接对应）、`reconcile`（服务端快照替换，需显式 `replace` API 并保留引用稳定性以免全树重渲染）、`unwrap`（快照读取）。产出 `docs/react-migration/state-pattern.md`，含"什么场景用哪个"的判定表和 3 个参考实现。
- [ ] 2.6 测试基建：删 `packages/ui/test/solid-jsx.ts`（hyperscript preload 补丁），改 app 的 `test:unit` / `test:browser` / `test:unit:watch` 脚本去掉 `--conditions=solid` 与该 preload，换 React 测试运行时；`component-tests` 的 `render from "solid-js/web"` fixture 换成 `createRoot` 封装。
- [ ] 2.7 `@aicraft/client/react`：新建导出子路径，平移 `client/src/solid/` 的 `data`、`connection`、`pty`、`retention`、`usage`（`lastAssistantWithUsage` 等被 gui-plugins 直接 import）。过渡期 `./solid` 保留为 deprecated alias（AGENTS.md 的实验/兼容规则：已发布的 SDK 路径改名要留 alias 到下个小版本）。
- [ ] 2.8 路由基座（D2）：搭好 react-router 的 route tree 骨架与 `params`/`navigate` 访问约定，先不接业务页面。
- [ ] 2.9 无头基座（D3）：`ui` 包里 `Accordion`/`Popover`/`Select`/`Dialog`/`Tooltip`/`HoverCard`/`ContextMenu`/`Tabs`/`Switch`/`Progress`/`Collapsible`/`Checkbox`/`RadioGroup`/`TextField` 的 Radix 封装层。
- [ ] 2.10 插件 SDK 契约设计（D4）：写 `docs/react-migration/plugin-sdk.md`——`ctx.use(token)` 返回形态、`useKeyed`/`useLatest`/`useVisitState` 签名、`Live<T>` 的中立表达、`bindPlugin` 在 React 下的等价物、第三方 bundle 的 shared module 清单（`react`/`react-dom`/`@aicraft/client/react`）。**先出文档 + 一个可编译的 spike，再进阶段 4。**
- [ ] 2.11 双栈边界桥（仅 D7=B）：`solidToReact` / `reactToSolid` 包裹组件，各自挂独立 root，禁止在同一棵 JSX 树内混用；加 dev-only 断言检测混用。

**退出门禁**：新建一个 `packages/app/src/__react-smoke__/` 试点页面（真实 Radix + zustand + react-router + react-query），在 `dev:desktop` 里可交互、typecheck 与 lint 全绿；`client/react` 有单测；状态模式文档评审通过。

---

## 阶段 3 — 自底向上迁移 UI 与逻辑

顺序按依赖方向（AGENTS.md：Core/Protocol → Server，UI 自下而上）。每批 10–20 文件、独立 session、批次 commit 信息 `refactor(<pkg>): <batch> solid→react`。

### 3.1 `packages/ui`（110 文件 / 17.4K 行）
基础组件库，被 app/session-ui/gui-plugins 依赖，先转。
- [ ] 原子件：icon、button、icon-button、tooltip、typography（含 `text-shimmer` 的 `Dynamic`）、forms/select、navigation/tab-*、feedback/toast（`solid-sonner`→`sonner`、`Portal`→`createPortal`）
- [ ] 无头层替换：accordion、popover、dialog、hover-card、context-menu、tabs、switch、progress、collapsible、checkbox、radio-group、text-field（D3）
- [ ] 特殊点：`overlays/tooltip/tooltip.tsx` 的 `spread from "solid-js/web"`（手写 props 合并）、`components/scroll-view.tsx` 的 `Portal`、`data-display/project-avatar`、`forms` 的 `solid-list`
- [ ] `@solid-primitives/*`（100 文件全仓，ui 内先清）：`event-listener`、`resize-observer`（`createResizeObserver` 92 处）、`media`、`storage`、`keyed`（`createKeyed` 151 处）→ React 等价 hook
- [ ] `ui/src/storybook/scaffold.tsx` + stories 框架（阶段 3.6）

### 3.2 `packages/session-ui`（70 文件 / 25.8K 行）
- [ ] tools/tool-renderer、timeline/session-timeline-row、components/session-review、v2/components/session-review-file-preview-v2 的 `Dynamic`
- [ ] **markdown.tsx + markdown-solid.tsx（D5）**：`isServer` + `render` → `renderToStaticMarkup`；`line-comment-annotations.tsx` 的 `render as renderSolid` 命令式挂载点改 `createRoot`
- [ ] file-search 的 `Portal`；`createStore` 24 文件按 D1 改
- [ ] `component-tests/` 4 个 fixture 换 React 渲染

### 3.3 `packages/client`（11 文件）
- [ ] `src/solid/` → `src/react/`，保留 `./solid` deprecated alias；跑 `packages/client` 的 `bun run generate`（AGENTS.md：改了 public Protocol/HttpApi 才需要，此处是 SDK 侧新增导出，按现有 generate 流程走）

### 3.4 `packages/app`（454 文件 / 110K 行）— 最大头，按目录分波
先逻辑后视图：**131 个含 solid 的非组件 `.ts` 文件**是状态与模型层，必须先定形，否则组件反复返工。

波次 A — 状态与模型层（`.ts`，按目录）：
- [ ] `runtime/`（32）：plugin 宿主 stores/ipc/closed-tabs、persistence/drafts（`createDraftStore` 25 处）
- [ ] `session/`（31）：route/screen/session-layout/session-resolution/resolution-machine、requests/model
- [ ] `shell/`（18）：state/scroll、titlebar/inbox-model + history-store、commands/palette
- [ ] `composer/`（13）：state、selection、history/store、attachments、editor/actions + interaction、quote-source
- [ ] `settings/`（9）、`providers/`（5）、`home/`（5）、`new-session/`（4）、`knowledge/`（4）、`workspaces/`（3）、`servers/`（3）、`inbox/`（1）

波次 B — 视图层（`.tsx`），按风险从低到高：
- [ ] 叶子与设置类：`settings/`、`providers/connect/dialog.tsx`（1,818 行）、`home/sessions/view.tsx`（1,215）
- [ ] `shell/`：`titlebar/inbox.tsx`（1,186）、`replica/sidebar.tsx`（1,538）、`titlebar/`、`module-page.tsx`
- [ ] `session/`：`timeline/answer-timeline.tsx`（965）、`requests/session-question-dock-experimental.tsx`（1,575）、route/screen/error
- [ ] `composer/editor/editor.tsx`（1,933 行，单文件最大，**单独一批并预留返工**）
- [ ] `runtime/plugin/`：host.tsx（1,078）、host-apis.tsx（1,224）、render.tsx、pane-drag.tsx —— 与阶段 4 合并处理
- [ ] `entry.tsx` / `app.tsx`：`render from "solid-js/web"` → `createRoot`；`Dynamic` → 组件变量

波次 C — 测试：
- [ ] `component-tests/`（60 文件）、`test-browser/`（57）、`e2e/`（102）中 63 个含 solid 的文件；`e2e/reproduction/timeline-suspense/` 的 vite 配置与 `main.tsx`
- [ ] `solid-router-cleanup.test.ts`、`solid-runtime.test.ts` 改为 React 等价断言（路由卸载清理、渲染运行时）
- [ ] `docs/standard/design/` 与 `packages/app/AGENTS.md` 的 Typography/Fonts/Scrolling 实现级约束按 React 校正（AGENTS.md 已声明设计规范优先）

### 3.5 `packages/gui-plugins`（78 文件 / 25.2K 行）
必须在阶段 2.10 的 SDK 契约定型之后。
- [ ] 逐 built-in 迁移：context（本轮 +1,526 行：`tab.tsx` 1,537、`assembly.tsx` 900、`treemap.ts` 127——模型调用/上下文装配面板）、file、review、browser、terminal、wsl、btw、pairing、updater、debug
- [ ] `createKeyed`/`createLatest`/`createVisitState` 消费点改 D4 的 hook 形态
- [ ] `ctx.t` 的函数式 label、`bindPlugin`、`Panel.list` 稳定对象返回等约定在 React 下重新表述（AGENTS.md 的 Localization/Performance 规则要同步改）
- [ ] machine 状态机（`terminal/machine.ts`、`wsl/machine.ts`、`updater/machine.ts`）保持纯函数，只改驱动层

### 3.6 `packages/web`（12）、`packages/stories`（15）、`packages/desktop`（10）、`packages/cli`（8）
- [ ] web：PWA 入口与 `@solidjs/meta`（6 文件）→ helmet 或删除；路由接 D2
- [ ] stories：`vite.config.ts` 的 `dedupe`/`@solidjs/router` mock（`mocks/solid-router.tsx`）、`src/frame.tsx` 的 `Dynamic`+`render`
- [ ] desktop：`src/renderer/index.tsx` 的 `render`；`src/main/plugin/module.test.ts` 的产物形态断言改为 React 插件产物
- [ ] cli：剩余 11 文件的 solid 引用

**退出门禁（每子阶段独立）**：该包 `bun typecheck` + `bun run lint:changed` 绿；`grep solid` 该包为空；相关 e2e/component test 绿；进度台账更新。

---

## 阶段 4 — 插件宿主与共享模块切换

风险最高、返工最贵的一段，单独成阶段。

- [ ] 4.1 `packages/app/src/runtime/plugin/module.ts`：shared module 表 `solid-js` / `solid-js/web` / `solid-js/store` / `@aicraft/client/solid` → `react` / `react-dom` / `@aicraft/client/react`。**必须保证单例**：宿主与插件解析到同一份 react，否则 hooks  dispatcher 冲突（校验：`react-dom` 不在插件 bundle 内重复打包，vite external + dedupe 双向确认）。
- [ ] 4.2 `packages/aix/src/gui/modules.ts`：外部共享清单同步；`gui/host.ts` 的 bundle 形态校验（`evaluatePluginBundle`）改判 React 产物。
- [ ] 4.3 SDK breaking 落地（D4）：aix 主版本 +1；`./tui` 子路径移除；发布迁移公告 + codemod；旧 `Accessor` 形态保留 deprecated alias 到下个小版本（AGENTS.md 实验/兼容规则）。
- [ ] 4.4 第三方兼容验证：`packages/app/component-tests/plugin-host.spec.ts` + `plugin-graph.spec.ts`（含逐个禁用 built-in 的矩阵）全绿；一个真实第三方 bundle fixture 在新宿主跑通。
- [ ] 4.5 生命周期与 teardown：AGENTS.md 的"Lifetimes"整节按 React 重写——`onCleanup`（448 处调用/259 文件）→ effect cleanup / `ctx.onCleanup`；`setup` 同步约束、`await` 后 owner 消失、reload 竞态、`ctx.signal` 中止检查，逐条给出 React 等价写法。
- [ ] 4.6 Suspense/Transition 规则重写：现有"`<Suspense>` 边界 + `startTransition` + `onIdle` preload"的整套性能约束（AGENTS.md Performance 节）在 React 下重新表述（`useTransition`、`Suspense`、`lazy` + preload），并保留"首屏之后不再 suspend"这条硬约束——它保护 timeline scroll 不被重置。

**退出门禁**：4.4 全绿；`dev:desktop` 下手动禁用/重载每个 built-in 无泄漏（用 `reports/` 或 devtools 核对 effect cleanup）；文档改写完成。

---

## 阶段 5 — 清尾与治理

- [ ] 5.1 删 `patches/solid-js@1.9.17.patch`（**先确认该补丁修的问题在 React 下不存在**，否则另立 issue）、`@corvu%2Fdrawer@0.2.4.patch`、`@dnd-kit%2Fdom@0.5.0.patch` 视替换方案决定去留。
- [ ] 5.2 全仓 `grep -i solid` 清零：含 `docs/`、`skills/`、`specs/`、`sdks/`、`services/`、`plugins/`（~50 个非源码文件）、i18n 文案里的 `solid` 提及、`strobe.json`、`bunfig.toml`。
- [ ] 5.3 死条目清理：catalog 里的 `@solidjs/start`（**已确认无任何使用者**）、`solid-js@1.9.17` patch 映射、`oxlintrc` solid 块。
- [ ] 5.4 全量验证：`bun run check`、`bun run dev:desktop`、e2e regression 全量、`bun test` 逐包（从 package 目录跑，不在根目录）。
- [ ] 5.5 性能复核：对照 AGENTS.md Performance 节逐条检查——timeline row 无新增工作、`Panel.list` 返回稳定对象、无 effect 链、无状态镜像；重点看 `createMemo`→`useMemo` 的 1,246 处是否引入过度 memo 或漏 memo 导致的重渲染（用 React DevTools Profiler 抽测 app 的 5 个热路径：timeline、composer、sidebar、settings、context panel）。
- [ ] 5.6 `CHANGELOG.md` 记录 breaking：TUI 下线、aix 插件 SDK 变更、`@aicraft/client/solid` → `/react`。

---

## 批次执行规范（每个批次照此走）

1. 一批 = 同一目录 10–20 文件；批次说明写死四段：文件清单 / 涉及 Solid API / 目标形态 / 验证命令。
2. 先跑 codemod 出机械 diff，人工只审语义敏感点（effect→deps、accessor→值、`<Show>` 的 fallback、`reconcile` 替换）。
3. 验证顺序：`bun typecheck`（该包目录）→ `bun run lint:changed` → 该包相关测试 → 需要时 `dev:desktop` 手测。
4. 每批一个 commit；失败不跨批累积。
5. 独立 session 执行批次，避免单 session 上下文膨胀（本项目每步重发全量上下文，超长 session 的成本是主要开销来源）。
6. 不在迁移批次里顺手重构、改视觉、加功能——发现问题记进台账另立任务。

---

## 风险登记册

| 风险 | 后果 | 缓解 |
|---|---|---|
| `createEffect`(580) → `useEffect` 依赖数组补错 | 静默不更新 / 无限重渲染，比编译错误难查 | 迁移前用 `createMemo` 优先原则消除可派生 effect；批次内强制"effect 必须写明同步的外部对象"注释（AGENTS.md 已有此规则）；Profiler 抽测 |
| `reconcile`(268) 语义丢失 | 服务端快照覆盖导致整树重渲染、timeline scroll 被重置 | D1 状态层显式 `replace` API + 引用稳定性测试；3.4 波次 A 先定形 |
| 插件 shared react 单例失效 | 第三方插件 hooks dispatcher 报错，整窗白屏 | 4.1 的 external/dedupe 双向校验 + 4.4 真实 bundle 验证 |
| `use:` 自定义指令（85 处）无对应物 | 逐个手工重设计，成本不可预测 | 阶段 0 先枚举 85 处用途分类，归入"能改 hook"与"必须改组件"两类，后者单独排期 |
| Kobalte→Radix 行为差异（34 文件） | 焦点管理、portal、受控行为回归 | 2.9 先做封装层 + 视觉/键盘 e2e；不要边换基座边改样式 |
| TUI 逻辑搬迁破坏 `aicraft run` / ACP | 非交互路径回归 | 1.1 先搬后删 + 1.3 手测；搬迁只搬纯逻辑 |
| 配置迁移丢用户数据 | 不可逆 | 1.1 的 `TuiConfigV1`/`TuiKeybind` 保留可读字段，1.3 加迁移测试 |
| 双栈共存期边界污染（D7=B） | 混用导致运行时崩溃 | 2.11 的 dev-only 混用断言 + "同一棵树不混用"硬规则 |

---

## 成本预估（按你给的价格表）

假设：每批 10–20 文件、约 25–40 步、平均上下文 150K token、缓存命中 85%。

| 阶段 | 规模 | 批次 | 空闲 | 高峰 |
|---|---|---|---|---|
| S0 基线与工具 | 脚手架 | 3 | ¥3 | ¥7 |
| S1 TUI 下线 | 搬 6 模块 + 删 511 文件(115K 行) + 孤儿清理 | 12 | ¥15 | ¥30 |
| S2 React 地基 | 依赖/构建/状态/路由/无头/SDK 设计 | 14 | ¥18 | ¥36 |
| S3 UI 与逻辑迁移 | 781 文件 / ~200K 行 | 55（×2 返工） | ¥120 | ¥240 |
| S4 插件宿主切换 | 高风险返工区 | 10 | ¥20 | ¥40 |
| S5 清尾治理 | ~50 非源码 + 全量验证 | 8 | ¥10 | ¥20 |
| **合计（中心值）** | | ~110 | **≈ ¥190** | **≈ ¥380** |

区间 **¥150–260（空闲）/ ¥300–500（高峰）**，建议预算封顶 ¥500。

比初估（¥80–110）上调的原因，都是扫描后才浮出来的：TUI 不是纯删除而是含 6 个模块的逻辑搬迁；app 里 131 个非组件逻辑文件构成独立状态层工程；Kobalte 34 文件要换无头基座；插件 SDK 是对外 breaking；63 个测试文件要跟着改。

省钱三招：① 全部批次跑空闲时段（直接砍半）；② 每批独立 session，禁止超长 session 堆上下文；③ codemod 覆盖机械改写，人工只审语义点——这能把返工系数从 ×2 压到 ×1.3，省约 ¥60。
