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
