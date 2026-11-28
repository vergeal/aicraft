# S0.1 基线冻结报告

日期：2026-11-29。基线 commit：`4f3b027e63`（origin/master 尖，subsystem/context 合并后）。
工作区：`/Users/ekko/.local/share/aicraft/worktree/2fd683/react`，分支 `solid-to-react`。

## 环境

- bun 1.4.4；node 22.16（默认）**不能跑 oxlint JS 插件**（加载 .ts 需 strip-types），必须用 node 24：
  `export PATH="$HOME/.nvm/versions/node/v24.16.0/bin:$PATH"`
- `bun pm trust --all` 已执行，8 个 postinstall 解锁；trustedDependencies 写入根 package.json。

## 基线修复（commit `eb8ac5caf6`）

合并到 master 尖后 `bun run check` 非本来就绿，先修掉三处改名遗留：

1. `packages/core/test/plugin/provider-opencode.test.ts`：import 自 `provider/aicraft`（文件不存在）→ `provider/opencode`（`7a5192f52f` 工具命名空间改名遗留）。
2. `packages/aix/src/gui/icon-name.ts`：context 面板新增图标后未重新生成 → `bun run generate`（gui-plugins `iconNamesMatch` 类型断言红）。
3. `bun.lock` / trustedDependencies：trust 落盘。

## 当前基线状态

### typecheck：33/37 绿

- **失败（baseline-failing，与 Solid 无关）**：`@aicraft/server#typecheck` 95 errors / 38 个测试文件（`Effect` 测试夹具的 Requires 泛型不匹配，疑似 effect 版本升级遗留）；`@aicraft/sdk` 仅级联。原仓库 master 同样红，不在迁移批次内追究，另立任务。
- 迁移全部相关包（app/ui/session-ui/gui-plugins/client/aix/desktop/cli/web/stories/core/context）：**绿**。

### lint：1504 warnings + 4 errors（全部 baseline-failing）

- `packages/diagnostics/src/recorder/scroll-trace.ts` ×3：`no-restricted-globals` Reflect（`dd3a3d57b8` 引入）。
- `packages/gui-plugins/src/context/tab.tsx:2`：`createEffect` import 违反 gui-plugins 禁令（`f2c8f6da47` 引入，代码有注释说明理由，属规则豁免场景，待 S3.5 迁移时随 React 改写消失）。
- 1504 warnings 为 anti-slop 存量，按 AGENTS.md"碰到的文件要清干净"在迁移批次内顺手清，不单独立项。

### dev:desktop 冒烟 / e2e regression

见本目录 progress.md S0.1b / S0.1c 行。

## 结论

进入 S1（TUI 下线）的门禁满足：迁移面全绿、已知红全部登记。
