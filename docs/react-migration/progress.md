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

## S3 — UI 与逻辑迁移

| 批次 | 内容 | commit | 验证 | 遗留 |
|---|---|---|---|---|

## S4 — 插件宿主切换

| 批次 | 内容 | commit | 验证 | 遗留 |
|---|---|---|---|---|

## S5 — 清尾治理

| 批次 | 内容 | commit | 验证 | 遗留 |
|---|---|---|---|---|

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
