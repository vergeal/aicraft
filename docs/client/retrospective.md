# 客户端重建复盘

> 记录 `solid-to-react` 分支这一阶段的完整经过：为什么开始、遇到了什么、查到了什么、改了什么、还卡在哪里、为什么最终决定不做「继续修补」。
>
> 写作目的只有一个：让下一个接手的人（或未来的自己）不必重走一遍排查。

---

## 1. 一句话结论

Solid → React 的逐文件迁移在本仓库产生了**结构性死循环**：渲染进程在首页渲染完成约 3 秒后进入 100%~236% CPU 的同步重渲染循环，界面失去响应。根因是 **dnd-kit 的 ref 契约与 Radix / React 的 ref 契约相互冲突**，而这类冲突是「两套心智模型混在同一棵树里」的必然产物。因此放弃继续修补，转为保留数据层、重写 UI 层。

---

## 2. 背景

- 仓库：AI Craft（`anomalyco/opencode` 的二次开发分支），主产品是 **Electron 桌面客户端**。
- 上一阶段目标：把客户端从 Solid 迁移到 React，参考 dsh（`~/Projects/deepseek-harness`）的架构。
- 基线：`origin/master` 尖端 `4f3b027e63`。
- 分支：`solid-to-react`。

迁移策略最初定为「双栈共存过渡，同一棵 JSX 树内禁止混用」（`docs/react-migration/progress.md` 的 D7 决策）。实际执行证明：**双栈共存这个前提本身就是最大的风险**——它允许 Solid 语义的代码以「看起来已经改完」的形式继续存活，而 React 的 ref / effect / 渲染时机与 Solid 完全不同。

---

## 3. 上一阶段已完成的工作

### 3.1 结构性删除

- **TUI 整体下线**，相关测试同步删除。
- **`solid-js` 与 `@solidjs/*` 从所有 `package.json` 移除**。
- 会话页整目录 `packages/session-ui/src/answer/` 删除，`package.json` 的 `"./answer"` 导出移除。

### 3.2 主要提交序列

| 提交 | 内容 |
| --- | --- |
| `0de9ab30b5` … `2dcc3dd9a9` | 冻结值清扫（把被 Solid 信号包裹的常量还原为普通值） |
| `2a9ad02a28` / `b36e14b840` / `edd293d9b2` / `51987d2b4e` / `8050a1d6a3` | 五个并行 lane 合并 |
| `5e59ea4760` | 黑屏与 hook 顺序修复 |
| `fb90e19912` | 61 个文件恢复 CSS 引用（迁移中断开的样式链） |
| `f497a39df8` / `344937568e` | 路由与 remembered session 处理 |
| `899c9f4c7d` | 渲染进程组件改用 React 状态 |
| `faa9de1a85` | 会话转写改为渲染期投影，删除渲染期 `let` |
| `163449efa3` | 会话页改建立在 `SessionTimeline` 上 |

### 3.3 迁移过程中修掉的典型问题

这些问题的共同特征是：**迁移后代码「看起来是 React」，行为却按 Solid 的时机执行**。

- `GlobalProvider`、`useControllerRegistry`、`tabs.store.filter` 的 hook 顺序 / 初始化顺序错误（`Invalid hook call`）。
- `runtime/persistence/storage.ts` 的 `useSyncExternalStore` 快照不稳定。
- `SettingsSearch`、`DesktopStartupReady`、`servers.health` / `synced`、`useData` 的订阅风暴。
- `providers/models/select-dialog.tsx`、`gui-plugins/file/list.tsx`、`pierre-tree.tsx` 的 DOM 生命周期问题。
- Tooltip 的 Radix 实现整个移除，只保留组件签名和那层 `div`。
- `packages/ui/src/context/dialog.tsx` 重写为 `DialogProvider` + `DialogHost`。

---

## 4. 故障现象

在迁移完成后启动客户端：

1. 窗口正常打开，首页 DOM 正常铺开。
2. 约 **3 秒后**界面完全失去响应（点击、滚动、悬停全部无效，macOS 显示「未响应」）。
3. 渲染进程 CPU 占用 **102% ~ 236%**，持续不回落。
4. `vite` dev server 随之挂死。

这是**稳定复现**的，与用户操作无关，只要首页渲染出来就会发生。

---

## 5. 量化证据

排查期间建立的客观指标（全部来自运行时探针与系统采样）：

| 指标 | 观测值 |
| --- | --- |
| `requestAnimationFrame` | 稳定 60fps（说明主线程未完全死锁，仍在跑任务） |
| React commits（前 3 秒） | 仅 5 次 |
| DOM 节点数 | 120 → 1167（首页铺开，2 秒内 0 次 `MutationObserver` 回调） |
| 卡死后 `Runtime.evaluate` | 全部超时，无法执行任意 JS |
| 渲染进程 CPU | 102% → 236% |
| `sample` 采样 | 1085 个样本全部在 `com.apple.main-thread`，栈深约 507 |
| 采样符号 | 大量 `v8::internal::compiler::*`、`ThreadIsolation::LookupJitAllocation`、`OptimizingCompileInputQueue::Prioritize` |

两个关键推断：

- **DOM 不再变化但 CPU 满载** → 这是「无产出、无收敛的重复工作」，不是正常渲染。
- **采样落在 V8 JIT CodeRange（`0x180000000` 区间）且符号不可达** → 主线程在跑 JIT 编译后的代码，`sample` 无法符号化。这也是 `lldb -p` 打不进去的原因。

---

## 6. 排查方法论

### 6.1 已排除的方向（二分验证）

| 假设 | 验证方式 | 结果 |
| --- | --- | --- |
| 动画 / 特效 / `backdrop-filter` 触发重绘 | 注入 `*{animation:none;transition:none;backdrop-filter:none;filter:none}` 后 reload | 排除（CPU 仍 95.5%） |
| 插件子系统 | `PLUGINS_OFF = true` 关闭全部插件加载 | 排除（CPU 反而到 236.6%） |
| 日志刷屏 / `Error.stack` 构造开销 | 把 `console.error/warn/log` 换成计数 + Proxy `Error` | 排除（`TICK 0` 时各计数正常，之后全超时） |
| V8 TurboFan 优化编译 | `--js-flags=--no-opt` 禁用优化 | 排除（CPU 仍 101%） |

### 6.2 关键手段：`Debugger.pause` 抓栈

`Runtime.evaluate` 在满载时不可用，因为 CDP 的求值需要排在主线程任务队列里。`Debugger.pause` 走的是 V8 的中断机制，能在任务执行间隙插入。

在插件关闭后，`Debugger.pause` 每轮都能抓到栈，共 14 轮，典型结果：

```
R11  frames=242:
  safelyDetachRef
  → ref
  → <anon>
  → set element
  → setState
  → commitMutationEffectsOnFiber
  → recursivelyTraverseMutationEffects

R12  frames=20:
  getTaskName
  → exports.jsxs
  → ContextMenuTrigger
  → renderWithHooks
  → updateForwardRef
  → beginWork
  → workLoopSync
  → renderRootSync
  → performWorkOnRoot
  → performSyncWorkOnRoot
  → flushSyncWorkAcrossRoots_impl
  → flushSpawnedWork
  → performWorkUntilDeadline

R13  frames=324:
  logComponentEffect
  → commitPassiveMountOnFiber
  → recursivelyTraversePassiveMountEffects   （重复 324 层）
```

三条栈互相印证：

- `safelyDetachRef` 出现 → **ref 正在被卸载并重新挂载**。
- `set element` → 落到 `@dnd-kit/abstract` 的 `draggable.element` setter。
- `performSyncWorkOnRoot` / `flushSpawnedWork` → **有东西在持续触发同步 flush**。

---

## 7. 根因

### 7.1 因果链

```
React 每次 commit
  → 元素的 ref 标识与上次不同
  → React 调用旧的 ref 回调并传 null（safelyDetachRef）
  → dnd-kit 的 sortable.ref(null)
  → sortable.element = undefined
  → dnd-kit 内部响应式状态变更（draggable.element setter）
  → useDeepSignal 的订阅者 setState
  → 触发新的渲染
  → Radix 合成出新的 ref 标识
  → 回到第一行
```

### 7.2 为什么 ref 标识每次都变

`packages/ui/src/navigation/menu/menu.tsx` 的 `MenuContextTrigger` 实现是：

```tsx
return <ContextMenu.Trigger asChild>{createElement(as, rest, children)}</ContextMenu.Trigger>
```

Radix 的 `ContextMenu.Trigger`（`asChild`）会用 `useComposedRefs` 把子元素的 ref 合并成一个**每次渲染都新建**的回调。因此只要行上的 ref 指向 dnd-kit 的 `sortable.ref`，React 在每次 commit 都会认为 ref 变了，执行一次 detach + attach。

### 7.3 两个契约的冲突

| 系统 | ref 契约 | 后果 |
| --- | --- | --- |
| React / Radix | ref 标识允许每帧变化，变化即 detach + attach | 必须假设 ref 会被反复调用 |
| dnd-kit | `sortable.ref` 回调会写入内部响应式状态 | 每次 attach/detach 都触发订阅者重渲染 |

两者单独都正确，组合起来就是**无限循环**。

涉及位置：

- `packages/app/src/shell/replica/sidebar.tsx:465`（`ref={sortable.ref}`，会话行）
- `packages/app/src/shell/replica/sidebar.tsx:741`（内联箭头，项目行）
- 同类结构还存在于 `packages/app/src/shell/titlebar/tab-strip.tsx`、`inbox.tsx`、`packages/app/src/session/composer/queue-panel.tsx`（均使用 dnd-kit）。

### 7.4 为什么局部修复无效

第一次修复把 `sidebar.tsx:741` 的内联箭头换成 `useCallback([sortable.ref])`，`attachRow` 的标识稳定了。但**外层 Radix 仍然每次渲染合成新 ref**，detach/attach 依旧发生，循环没有消失（CPU 仍 102%）。

这说明问题不在某一行写法，而在**这套依赖组合本身**。

---

## 8. 已改动的代码（本次未提交 → 现已提交）

| 文件 | 改动 |
| --- | --- |
| `packages/app/src/shell/replica/sidebar.tsx` | 项目行的内联 ref 改为稳定的 `useCallback`（未彻底解决，但消除了一个不稳定来源） |
| `packages/app/src/home/scroll.ts` | 首页滚动控制器重写，减少每帧布局读取 |
| `packages/app/src/home/sessions/search.ts` | 搜索规范化与分段逻辑修复 |
| `packages/app/src/home/sessions/view.tsx` | 移除渲染期开销（`Intl.DateTimeFormat` 每次重建、placeholder 定时器） |
| `packages/app/src/runtime/plugin/host.tsx` | 删除渲染期 `machineRef.current = machine` |
| `packages/app/src/runtime/plugin/mounted-session.ts` | 新增 `attachmentRef`，修正依赖循环 |
| `packages/app/src/runtime/plugin/host-apis.tsx` | `screen(value)` 改为字段比较 |
| `packages/app/src/runtime/plugin/render.tsx` | 插件样式渲染时机修正 |
| `packages/app/src/session/screen-layout.ts` | 布局测量修复（两处） |
| `packages/app/src/session/timeline/message-timeline.tsx` | 时间线渲染修复 |
| `packages/aix/src/gui/reactive.ts` | `useVisitState` 的订阅修复 |
| `packages/ui/src/state/store.ts` | store 快照稳定性修复 |
| `packages/gui-plugins/src/details/popover.tsx` | 弹层生命周期修复 |
| `packages/desktop/src/main/windows/early.ts` | 新增 `AICRAFT_DESKTOP_DEVTOOLS=1`，页面加载前打开 DevTools（保留） |

排查期间加入的临时开关 **已全部清除**：`PLUGINS_OFF`、`AICRAFT_DESKTOP_NO_OPT`、以及所有 `RENDER:*` / `USEDATA` / `STORE_W` / `CMD_REG` / `PSTART` / `RECONCILE_DIFF` / `PLUGIN_ADD` / `PLUGIN_EVT` 探针。

---

## 9. 当前的难点

### 9.1 半迁移代码的心智模型混杂

这是最根本的难点。909 个文件里，一部分是按 Solid 时机写的、一部分是机械替换成 React API 的、一部分是新写的 React。三者在同一个组件树里，任何一次修改都要先判断「这行原来是什么意思」。

典型症状：

- 渲染期 `setState`（Solid 的 `createEffect` 被替换成 `useEffect` 或在 render 里直接写）。
- 不稳定 ref（Solid 的 `ref` 是赋值属性，React 的 ref 是生命周期回调）。
- 订阅风暴（Solid 的细粒度信号被换成整个 store 订阅）。
- hook 顺序错误（Solid 允许条件式 `createEffect`，React 不允许条件式 hook）。

### 9.2 从未完整跑通

迁移是以「逐文件替换 + 类型检查通过」推进的，客户端的完整启动与交互从未被系统地验证过。因此**已知故障（死循环）只是第一个，不是唯一一个**。剩余故障的数量未知。

### 9.3 验证成本极高

- `vite` dev server 在渲染进程卡死后会一起挂掉，每次验证都要完整重启（60–100 秒）。
- 满载时 `Runtime.evaluate` 不可用，只能用 `Debugger.pause`。
- 探针本身会改变被测对象：`new Error().stack` 在 Electron 里经 vite 转发是同步 IPC，属于测量干扰。
- 本机没有 `rg`（早前的 `rg` 结果全是 `command not found` 的假阴性），没有 `timeout`。

### 9.4 构建与检查的噪音

- `bun run lint:changed` 不可用。
- `Pairing web UI build failed with code 1`（与主问题无关）。
- 插件 `changhong.aicraft.hyt` 报 `Plugin GUI bundle requires a module the app does not share: solid-js/web`——这是迁移遗漏的残留信号。

---

## 10. 决策

### 10.1 放弃「继续修补」

理由不是「修不好」，而是**修好一个还会继续出现同类问题**。死循环的根因是两套 ref 契约冲突，而这类冲突只会在「Solid 语义的代码 + React 语义的代码 + 第三方库的 React 假设」三者共存时出现。只要这个共存状态存在，同类故障就会以不同形式复发。

### 10.2 不采用「搬 dsh 客户端」

dsh（`~/Projects/deepseek-harness`）是一个完整的 React 客户端，但它有两个硬性障碍：

1. **UI 是 cordis 插件**。`packages/client/ui-chat` 的运行时依赖只有 `schemastery`，数据全部来自 cordis `ctx` 注入。只搬 UI 会得到一堆悬空依赖；整体搬则要同时引入 719 个文件、40+ 个 client 包和 cordis 运行时。
2. **数据层不同源**。dsh 用 `dsh-api-gateway` 事件模型，本仓库用 Effect `HttpApi` + durable session events。搬过来必须写整层适配器。

结论：搬 dsh 是「换主干」，不是「修客户端」。

### 10.3 不采用「搬 memory/context 到 dsh」

这条路技术上可行且范围最小（`packages/memory` 1468 行零依赖，`packages/context` 618 行只依赖 `effect` 的 `Effect`/`Layer`），但它意味着**以 dsh 为主干、放弃本仓库客户端**。与「未来持续开发本站客户端」的目标不符。

### 10.4 选定方案：保留数据层，重写 UI 层

- `packages/protocol`、`packages/core`、`packages/sdk`、`packages/server` 保持不动。
- `packages/app` 以单一 React 心智模型重建。
- 五条架构规则写入 `docs/client/README.md`，作为新代码的准入门槛。

预估范围：主路径（外壳 + 首页 + 会话页）约 50 个文件，而不是 909 个。

---

## 11. 环境事实（供后续排查参考）

- 机器：Intel i7-9750H，真 x86_64（非 Apple Silicon / Rosetta）。
- `0x181d…` / `0x181f…` 是 **V8 JIT CodeRange**，不是系统库；`sample` 对它无法符号化。
- `packages/desktop/src/main/lifecycle/configure.ts` 启用了 `DocumentPolicyIncludeJSCallStacksInCrashReports`（`jsCallStackFeature`），会让 V8 为崩溃报告记录 JS 调用栈，排障时注意它会放大栈相关开销。
- 只有 `console.error` 经 vite 转发到主进程日志；`console.log` 看不到。
- 隔离后端启动参数（避免与其它工作区冲突）：

```bash
export AICRAFT_DESKTOP_TEST_ROOT=<隔离目录>
export AICRAFT_DESKTOP_ISOLATED_SERVER=1
export AICRAFT_DESKTOP_ISOLATED_PORT=7881
export AICRAFT_DESKTOP_SERVER_CHANNEL=local
export AICRAFT_DESKTOP_REMOTE_DEBUGGING_PORT=9351
export AICRAFT_DESKTOP_DEVTOOLS=1
bun run dev:desktop
```

- CPU 采样：`ps -A -o pid,%cpu,command | grep "Helper (Renderer)"`。
- 抓栈：CDP `Debugger.enable` + 轮询 `Debugger.pause`（`Runtime.evaluate` 在满载时不可用）。

---

## 12. 时间线摘要

| 阶段 | 内容 | 结果 |
| --- | --- | --- |
| 1 | 五个 lane 并行迁移 Solid → React | 合并完成 |
| 2 | 黑屏、hook 顺序、CSS 断链、`useData` 风暴 | 逐个修复，能启动 |
| 3 | 首页 3 秒后 CPU 满载 | 稳定复现 |
| 4 | 二分排除：动画、插件、日志、V8 优化 | 全部排除 |
| 5 | `Debugger.pause` 抓栈 | 定位到 React 同步渲染 + ref 循环 |
| 6 | 定位到 dnd-kit `draggable.element` + Radix 合成 ref | 根因确认 |
| 7 | 局部修复（稳定 `useCallback`） | 无效，证明是结构性冲突 |
| 8 | 决策：不再修补，转重建 | 进入本阶段 |
