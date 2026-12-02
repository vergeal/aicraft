# AGENTS.md

## 生成与依赖

- 改公共 Protocol 或 Server 的 `HttpApi` 后，从 `packages/client` 运行 `bun run generate`。不要手改生成文件。
- 运行时依赖方向：Schema → Core / Protocol → Server。客户端运行时代码可依赖 Schema 和 Protocol，不可依赖 Core 或 Server；`sdk` 负责组合 Client、Core、Server。

## 项目形态

- 这是 AI Craft（`vergeal/aicraft`）的二次开发 fork，上游是 `anomalyco/opencode`。产品是 Electron 桌面客户端（`packages/desktop` + `packages/app`），不是 TUI。
- 默认启动：仓库根目录 `bun run dev:desktop`。只改客户端时，不动 TUI、CLI 交互和上游发布流程。
- 开发基线是 `origin/master`，不是落后的 `origin/dev`。差异和变基都对比 `origin/master`。
- 不向上游提 PR，成果落在本 fork。

## 桌面实时诊断

- Playwright 连接运行中的桌面应用：`chromium.connectOverCDP(endpoint, { noDefaults: true })`。不加 `noDefaults` 会在连接期间模拟浅色模式，导致跟随系统主题的应用闪一下浅色。
- 除非明确要求，不要对用户实时窗口模拟配色或减少动态效果；这些场景用隔离测试上下文。

## 客户端 UI

- 遵循 `docs/standard/design/`，它优先于一般样式习惯和 `packages/app/AGENTS.md`；冲突时以设计规范为准，并修正另一份文件。先读 `README.md`、`01-principles.md`，交付前对照 `checklist.md`。
- 不硬编码颜色、字号、间距、圆角。用已有语义变量（`--v2-*`、`--font-*`、`--line-height-*`、`color-mix()` 等）。`tokens.css` 里的 `--p-*`、`--c-*`、`--density-*` 是设计侧参考，映射到已有变量，不要引入未定义 token；新 token 须通过 `19-governance.md` 的四问门槛。
- 状态样式由可访问状态（`aria-*`、`data-state`）驱动，不用 `.is-active` 这类无关类名表达状态。
- 所有用户可见文案走 i18n：加 key 时同时写 `zh.ts` 的简体中文；UI 不硬编码英文。
- 每个 UI 改动都要在 Electron 客户端验证，只在 Web 或 TUI 确认不够。

## 分支与提交

- 分支名最多三个词、连字符分隔，不用斜杠或 `feat/`、`fix/` 前缀。例：`session-recovery`、`fix-scroll-state`。
- 提交用 `type(scope): summary`。type 为 `feat`、`fix`、`docs`、`chore`、`refactor`、`test`。scope 可选，用受影响的包或区域（`app`、`desktop`、`session-ui`、`ui`、`core`、`server`、`sdk`、`plugin`）。
- 不加 `.changeset`、上游发布 SVG 或 beta "What's new" 条目；本 fork 不发布到上游 beta。

## 代码风格

- 一个函数能放完就放完，除非需要复用或确实复杂。不要预先抽取一次性 helper；只在复用、隐藏复杂边界或命名了真实概念时才抽。
- 未知值在拥有它的边界验证一次，向内传有类型的值。不要对 schema、构造函数或内部类型已保证的值重复验证。
- 为推测性竞态或安全边界增加复杂度前，先说明具体失败模式、可能性和成本并获用户认可；不要为理论健壮性悄悄扩范围。
- 避免 `try`/`catch`、`any`、`else`（用提前返回）、不必要的解构（用点号）。优先 `const`、三元、函数式数组方法、类型推断。用 Bun API（如 `Bun.file()`）。
- 导入：不别名、不星号、不用类型位置的 `import("...")`。需要命名空间时按名称导入模块自身的导出命名空间。大型模块优先动态导入，在需要它的最窄作用域顶部解构。
- 只用一个值就内联，减少变量数。
- 在 `src/config` 新增配置模块时，遵循文件顶部的自导出模式（如 `export * as ConfigAgent from "./agent.js"`）。
- Effect generator 中先绑定服务到命名变量再调用，不用 `yield* (yield* Foo.Service).bar()`。
- Drizzle 字段用 snake_case，不重定义列名字符串。
- 复杂逻辑让主函数走 happy path，细节放下面小 helper；helper 不返回 `Effect`，除非真有副作用。解析不可信 JSON 优先用 `Schema.UnknownFromJsonString`、`Schema.decodeUnknownOption`。
- 注释只写非显然约束和意外行为，不写显而易见的赋值和控制流。

## 实验性 API

- 路径 `/api/experimental/<group>/...`，OpenAPI 标识 `experimental.<group>.<method>`，SDK 为 `client.experimental.<group>.<method>`；描述写 "Experimental: may change without compatibility guarantees."
- 稳定端点上的实验性字段/参数放 `experimental` key 下（`experimental.<name>`）。
- 新端点和新的默认行为从实验性开始。毕业时移出 `/api/experimental`、去掉前缀、在 `CHANGELOG.md` 注明。
- 实验性 HTTP 路由不保留别名，直接改名/移除并更新调用方。
- 已发布 SDK/插件 API 的破坏性移动保留旧路径和类型名，标记 `@deprecated` 并注明替代项和 "Removed in the next minor"。生成的 SDK 移动由 `packages/client/script/generate.ts` 的 `compile(..., { aliases: true })` 提供，不手写。
- 实验性插件钩子命名 `experimental.*`。

## 测试

- 尽量不用 mock，不用 `globalThis.*`（除非唯一选择）。测实际实现，不把逻辑复制进测试。
- 测试不能从仓库根目录跑；从包目录跑，一次一个文件（如 `packages/core` 下 `bun test test/session-runner.test.ts`）。单命令超时 ≤30s，目标 5s；超时后重跑而非等待。
- 写或改测试前读对应 `AGENTS.md`：`packages/app/e2e/AGENTS.md`、`packages/session-ui`、`packages/desktop/AGENTS.md`。`.aicraft/skills` 是项目技能，不是测试技能。

## 检查

- 迭代时只验证改动的包：包目录下 `bun typecheck` 和 `bun run lint:changed`。`bun run check`（完整 lint + typecheck）是提交前最终验证，不要每改一点就跑。
- 不直接运行 `tsc`。本地 `typecheck` 用 `bun check`；CI 和发布用 `typecheck:tsc`（`@typescript/native`）。两者不一致以 `tsc` 为准，用 `bun run typecheck:tsc` 复现。
- `bun check` 目标 TypeScript 7.1，不是 `process.versions.typescript` 报的 `7.0.2`（oven-sh/bun#46536）。两者报错不同时，向 oven-sh/bun 提最小无依赖复现并附双方输出。TS5088、TS2883 这类声明生成错误只应出现在 `tsc`，不要上报。