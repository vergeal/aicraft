# Solid → React 迁移进度台账

规则：每批一行；批次失败不跨批累积；基线已知红项标 `baseline-failing`，后续批次不追究。
基线 commit：`4f3b027e63`（origin/master 尖）。计划入口：根目录 `PLAN.md`。

## 决策门（2026-11-29 确认，按推荐项执行）

| # | 决策 | 定案 |
|---|---|---|
| D1 | 状态管理 | zustand + immer（reconcile → 显式 replace API） |
| D2 | 路由 | react-router v7 library 模式 |
| D3 | 无头基座 | Radix UI |
| D4 | 插件 SDK | 框架中立化 + React adapter（aix major bump，alias 保留一个小版本） |
| D5 | SSR markdown | renderToStaticMarkup |
| D6 | cli | 保留，只服务 run / acp / server 管理 |
| D7 | 迁移策略 | 双栈共存过渡，同一棵 JSX 树内禁止混用 |

## S0 — 基线与工具

| 批次 | 内容 | commit | 验证 | 遗留 |
|---|---|---|---|---|
| S0.1 | 基线冻结：bun run check | eb8ac5caf6 | lint/typecheck 跑通；已知红登记 baseline-failing | server 测试 95 错(effect 泛型)、diagnostics Reflect×3、tab.tsx createEffect×1 |
| S0.1b | dev:desktop 冒烟 | - | 被占端口阻塞(5173/9222 属 aicraft-context 工作区) | 待端口空闲补跑 |
| S0.1c | e2e regression 全量 | | | |

## S1 — TUI 下线

| 批次 | 内容 | commit | 验证 | 遗留 |
|---|---|---|---|---|
| S1.1a | mini/tool → util/tool-output（含 tool-display/filetype/path-format/todo 搬迁，types 拆入 util/tool-part；tui re-export；cli run/noninteractive/acp 改直连 util；compat 测试钉类型镜像） | 4448e1d54b | util/tui/cli typecheck 绿；tui mini 测试套 408 pass 与基线红集合一致；cli import-boundaries 5 pass | dev:desktop 冒烟待补 |
| S1.1b | auth-form/config-directories/safe-watch → util；plugin-discovery → @aicraft/aix；tui re-export；cli 消费点切新路径 | ecc02b0107 | util/tui/cli typecheck 绿 | — |
| S1.1c | tui config v1+v2 数据 schema → util/tui-keybind(-v1)/tui-config(-v1)；tui 侧降级为 shell；auth-form 镜像改宽类型修 tsc 逆变；cli compat 测试补 auth-form | f52cb602e0 | util/tui/cli typecheck 绿；tui config/keybind/form 测试 40 pass；cli compat+boundaries 7 pass | — |
| S1.2a | cli 交互路径删除：mini.ts/mini-host.ts/handlers mini+default tui run/timeline/update-preflight/cli dev vite 套；build 脚本 solid/opentui/simulation-graph 钩子清理；import-boundaries 重写为反向断言（cli 不再引 tui/opentui/solid）；bunfig preload 删 | 4506c69d2f | cli typecheck 回到基线红（index.ts:95、web-ui.test.ts）；import-boundaries+compat 7 pass；run 测试 16 pass；config 测试 18 pass | — |
| S1.2b | 整删 packages/tui（511 文件/115K 行）+ 孤儿包 merman/latex；theme 包整删（唯一源码是 tui 层）；aix 删 src/tui SDK 与 opentui 依赖（gui SDK 的 solid 依赖按 D7 保留）；simulation 删 frontend/recording 适配层；root catalog/overrides/scripts/turbo 清 opentui | 56701c2f47 | theme/simulation/aix/util typecheck 绿；cli 基线红不变；cli 39 pass、simulation 29 pass；全仓 @opentui 仅剩 tsconfig 注释级引用已清 | aix host.ts 的 tui entry kind 解析留 S4 随 React adapter 移除（不断链） |
| S1.2c | cli.json 死链整删：Config service/schema/migrate、util tui-config(-v1)/tui-keybind(-v1)、safe-watch、www schema 生成链；plugin 命令族（add/list/check/update/remove）删 TUI-only 分支改纯 server 侧 | 6c91520de8 | cli/util typecheck 基线红不变；oxlint 0 error；debug-config 2 fail 经 stash 对照为既有红（server 依赖路径），非本批引入 | protocol features.tui 与 app/desktop UI 的 tui part 展示链留 S4 |
| S1.2d | www 文档下线：cli/tui、cli/keybinds、cli/theme、cli/plugins、cli/config、build/plugins/cli、themes 七页 + settings.png；navigation 摘条目；providers/console/build/index 等交叉引用改指 desktop 与 auth 命令；app i18n 的 cli.json 文案删 | 8ac1327df2 | www typecheck 0 error；bun run build 通过；validate-links 通过 | — |

## S2 — React 地基

| 批次 | 内容 | commit | 验证 | 遗留 |
|---|---|---|---|---|
| S2.1 | zustand + immer 状态层（`createStore` / `mutate` / `replace` / `snapshot`）、`liveStore` 活体代理、`createSetStore` / `applySetStore`、`useStore` / `useStoreValue` / `useStoreOnce` | 多批 | 各包 typecheck 绿 | — |
| S2.2 | 路由换 react-router v7 library 模式；`@vitejs/plugin-react` 钉 6.3.0（新版与当前 React 19 的 Fast Refresh 冲突致白屏） | 多批 | dev:desktop 能过 splash | — |
| S2.3 | `createSimpleContext` 语义改写：`init` 每渲染调用（React 的 hook 契约），value 每次新对象，`gate` 每渲染重读 | — | 各 provider 恢复正常渲染 | 每渲染新对象会让所有消费者重渲染，属于该 helper 的既定代价 |

## S3 — UI 与逻辑迁移

| 批次 | 内容 | commit | 验证 | 遗留 |
|---|---|---|---|---|
| S3.1 | Kobalte → Radix 词汇替换（`onCheckedChange` / `onValueChange` / `checked="indeterminate"` / `delayDuration`） | 多批 | typecheck 绿 | — |
| S3.2 | 全包 typecheck 归零（ui、session-ui、client、core、protocol、desktop、gui-plugins、aix、schema、app） | 多批 | 0 error | — |
| S3.3 | 运行期第一批：模块级 hook、渲染期状态机推进、渲染函数体内声明组件、异步回调持快照、`persisted()` 每渲染重建、`createSimpleContext` init 语义 | `0de9ab30b5` | 界面能过 splash、插件全 active、主壳渲染 | 见 S5 |

## S4 — 插件宿主切换

| 批次 | 内容 | commit | 验证 | 遗留 |
|---|---|---|---|---|
| S4.1 | aix 去 TUI SDK 与 opentui，gui SDK 框架中立 + React adapter | 见 S1.2b | aix typecheck 绿 | — |
| S4.2 | `PluginSetupHost`：setup 在渲染期由模块级 host 调用，`settle` 在 effect 里回报；修复 `Invalid hook call` | — | 插件全 active | setup 渲染期写 store 会触发 "Cannot update a component while rendering" 警告，非致命 |

## S5 — 清尾治理

| 批次 | 内容 | commit | 验证 | 遗留 |
|---|---|---|---|---|
| S5.1 | server controller 架构：含 hook 的工厂改真 hook（`useServerSync` / `useServerNotificationState` / `useConnectionSync`），每台服务器一个 `ServerControllerHost` 在渲染期调用；`ctx` 用稳定对象 + 活 getter；`dispose` 幂等；loader 按 owner 比对释放 | `0de9ab30b5` | typecheck 绿 | — |
| S5.2 | 渲染期重建的持久资源收进 `useStoreOnce` / `useRef`（约 40 处组件体 `createStore`） | `0de9ab30b5`、`35a7529087` | typecheck 绿 | — |
| S5.3 | 启动期 effect 补依赖：`HomeNewChat`（tabs 未 hydrate 就 return 且永不重试）、标签清理、session 保留策略、自动批准设置改为活体读取 | `35a7529087` | typecheck 绿 | 待运行时复验 |
| S5.4 | `createServerSessionEntries` / `createKnownServerSessions` 去 hook 化（它们被放在 `flatMap` 里每服务器调用一次，hook 顺序随服务器数量变化会直接崩） | 待提交 | typecheck 绿 | — |
| S5.5 | 清理误提交的 `probe*.tmp.mjs` 调试脚本 21 个，`.gitignore` 补 `*.tmp.mjs` | `208b89f0e2` | — | — |
| S5.6 | 冻结值清扫收尾：settings/titlebar/home/knowledge/workspaces/plugin 注册表/知识库目录选择器 | `678746b5d0`…`1448dcd78e` | typecheck 绿 | 待运行时复验 |
| S5.7 | gui-plugins：文件列表虚拟行、终端挂载、review 选区、花费读数改为渲染期求值；探针失败记忆收进 `useState`；setup 内的懒取值恢复访问器形态 | `2a9ad02a28` | typecheck 绿 | — |
| S5.8 | session/draft：请求 dock、composer 芯片、fork 对话框、新建会话目录去冻结；5 处嵌套 effect 拆除 | `b36e14b840` | typecheck 绿 | — |
| S5.9 | 路由层与 session-ui 剩余冻结：`TargetServerRoute` 的连接、workspace 选择器副标题、错误卡文本、review 工具栏标题/统计 | `edd293d9b2`、`51987d2b4e` | typecheck 绿 | — |

## 当前未完成（按优先级）

1. `workspaces/files/model.tsx` 的 `scope` 固定在首个目录：`FileProvider` 不随 workspace 重挂载，切到另一 workspace 的会话后文件树、composer 文件搜索、评论仍查旧目录。修法二选一（需定）：按 `directory` 给 `FileProvider` 加 `key` 重挂载；或在 `init` 里检测 scope 变更并重建 `owned`。
2. `session/screen.tsx` 的 `attachment.region(region)` 只在挂载时注册一次，而 `createRegion` 每渲染返回新对象，host 侧永远拿到首帧快照。
3. 两个 question dock 的 `command.register` 回调闭包住 `store` 快照（`disabled`/`when`/`back`/`jump`/`cycle`），`tab` 变化不反映。
4. `session/usage-exceeded-dialogs.tsx` 的监听器只读一次 `params.id`。
5. 运行时验证：dev server 已停，需用户重启后跑主链路清单。

## S2 实测数据（codemod 覆盖能力）

| 包 | 自动可转 | 需人工 | 说明 |
|---|---|---|---|
| ui | 50 | 58 | Kobalte→Radix 22 个是主要人工项 |
| session-ui | 31 | 34 | |
| gui-plugins | 19 | 59 | 多为 SDK hook 形态 |
| app | 139 | 257 | 状态层与 effect 依赖占多数 |
| client | 2 | 1 | |
| **合计** | **241** | **409** | 需人工的 409 个文件是重写而非改写 |

阻塞原因分布（全仓）：effect 依赖数组、setter 调用、Kobalte 组件替换、createStore 语义、resize-observer/event-listener primitives。
