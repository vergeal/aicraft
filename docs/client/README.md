# 桌面客户端重建

> 本目录是 `solid-to-react` 迁移失败后转入重建阶段的纲领与档案。
> 迁移台账（历史）仍在 `docs/react-migration/`，那是上一阶段的记录，不作为当前基线。

## 1. 目标

**用一个统一的 React 心智模型重建桌面客户端 UI，让它可以持续开发下去。**

展开成三条可验收的约束：

1. **单一框架**。客户端只存在 React 一种渲染模型。不允许在任何文件里出现 Solid 的信号语义（`createEffect` / `createSignal` / `onMount` / `ParentProps` 的访问器函数约定）与 React 的 hook 语义共存。
2. **单一数据流**。后端数据只有一个入口（`packages/sdk` + `packages/core` 的 store），组件不自己保存后端数据的副本，不直接发请求。UI → action → store → selector → UI，方向不可逆。
3. **可验证**。每一个里程碑都必须能在 Electron 客户端里真实启动、真实交互、真实采样 CPU。不能只在 Web 构建或类型检查里通过就算完成。

## 2. 非目标

明确写下来，避免重演上一阶段的失焦：

- **不重写数据层**。`packages/protocol`、`packages/core`、`packages/sdk`、`packages/server` 是既有资产，重建只发生在 UI 层。
- **不搬 dsh 的 cordis 架构**。dsh 是完整的 React 客户端，但它的 UI 包是 cordis 插件，数据来自 `ctx` 注入。搬它意味着同时搬 719 个文件、40+ 个 client 包和一套陌生的依赖注入模型，再接一层 aicraft SDK 适配器。那是换主干，不是重建。
- **不追求一次性复刻全部功能**。上一版 UI 有 909 个文件，其中设置、插件宿主、终端、编辑器、语音、知识库、多服务器配对占了绝大部分。这些按需重建，不在里程碑主线内。

## 3. 架构原则

这五条是硬性规则。任何新增代码违反其中一条，不合并。每一条都对应上一阶段真实踩过的故障。

### 规则 1：渲染必须纯

`render` 期间只允许读取，不允许写任何外部状态。

- 不允许在组件函数体里给 `ref.current` 以外的东西赋值。
- 不允许在 `render` 期间调用 `setState`、写 zustand store、调用外部响应式系统的 setter。
- `ref` 回调只允许写 `ref.current`。禁止在 ref 回调里写会触发重渲染的状态。

> 对应故障：`sidebar.tsx` 的拖拽行把 `sortable.ref(element)` 放进 ref 回调，而 dnd-kit 的 `ref` 会写内部响应式状态，导致每次提交都「卸载→重挂→重渲染」。

### 规则 2：副作用只发生在 effect 和事件处理器里

所有与 React 外部世界的同步（订阅、定时器、DOM 测量、网络）只出现在 `useEffect` / `useLayoutEffect` / 事件处理器中，并且每个 effect 必须写清楚清理函数。

### 规则 3：数据单向

- 组件不直接 `fetch`，不 import SDK 直接请求。
- store 是唯一的数据副本。组件通过 selector 读取自己关心的最小切片。
- 一个 action 只改一处状态。

> 对应故障：`useData` 单个 effect 触发 1000 次、插件 reconcile 循环数十次，都是订阅粒度和数据副本失控。

### 规则 4：高频值不进 React state

滚动位置、拖拽落点、hover、指针跟随这类每帧都可能变化的值，走 DOM 属性、`ref`、CSS 变量，不要走 `setState`。

> 对应故障：`sidebar` 在 `onDragMove` 里对每个落点变化 `setDropSlot`，把拖拽变成了高频重渲染源。

### 规则 5：先状态机，后视图

有生命周期的东西（连接、发送、加载、拖拽、启动）先写 `machine.ts` 的纯 `transition`，再写视图。视图只读 selector、只发事件。

仓库已有先例：`src/composer/machine.ts`、`src/session/requests/auto-approve-machine.ts`、`packages/desktop/src/main/deep-links/machine.ts`。

## 4. 分层

```
packages/protocol   Effect HttpApi 契约（保留，不改）
packages/core       session 状态与聚合（保留，不改）
packages/sdk        生成客户端（保留，随协议重新生成）
packages/server     服务端（保留，不改）
packages/app        ← 重建对象：纯 React UI
```

`packages/app` 内部的职责边界：

```
src/app/       根组件、Providers、路由装配
src/shell/     外壳：侧栏、标题栏、布局、窗口控件
src/home/      首页：会话列表、项目分组、搜索
src/session/   会话页：时间线、工具块、输入框、权限
src/data/      SDK → store 的适配层（唯一允许碰 SDK 的地方）
src/ui/        通用基础组件（按钮、弹层、滚动容器）
```

## 5. 里程碑

| 编号 | 内容 | 验收方式 |
| --- | --- | --- |
| M0 | 骨架：Electron 启动 → React 挂载 → 空白布局 | 客户端能启动，渲染进程 CPU 空闲时 < 5% |
| M1 | 外壳：单侧栏 + 内容区 + 路由 | 侧栏渲染会话列表，切换路由不重载 |
| M2 | 首页：会话列表、项目分组、搜索 | 数据来自真实后端，滚动流畅，无高频重渲染 |
| M3 | 会话页：消息时间线 + 输入框 | 能开一条真实会话并收到回复 |
| M4 | 工具与权限：工具调用块、确认流程 | 工具调用可见、可批准 |
| M5 | 增量补齐：设置、模型选择、附件 | 按需 |

每个里程碑的验收都以「Electron 里跑通 + CPU 可接受」为准，不以 `tsc` 通过为准。

## 6. 与上一阶段的区别

| | 上一阶段（迁移） | 本阶段（重建） |
| --- | --- | --- |
| 手段 | 在既有 Solid 结构上逐文件替换 | 保留数据层，重写 UI 层 |
| 心智模型 | Solid 与 React 混杂 | 只有 React |
| 验证 | 以类型检查为主 | 以客户端真实运行为主 |
| 失败模式 | 结构性死循环反复出现 | 由上述五条规则从设计上排除 |

## 7. 相关文档

- `docs/client/retrospective.md`：为什么放弃迁移、故障根因、已改内容、遗留难点。
- `docs/react-migration/`：上一阶段的历史台账，仅供参考。
