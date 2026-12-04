# AI Craft 客户端设计语言

本文件是客户端样式的唯一规范。`packages/app`、`packages/ui`、`packages/session-ui`、`packages/gui-plugins` 的任何视觉改动都必须符合这里的规定；与本文件冲突的旧注释、旧 token 名，一律以本文件为准并顺手修正。

`packages/web` 是不加载本套 token 的独立分享站点，不受本文件约束。

## 1. 总原则

1. **只有一套。** 同一个视觉角色在整个客户端里只有一个实现方式：一种浮层背景、一种卡片背景、一种按钮圆角、一套圆角阶梯、一套字号阶梯。
2. **组件里不写裸值。** 颜色、字号、行高、圆角、阴影、描边、时长一律取语义变量。新增字面量即视为缺陷。
3. **状态写到可访问属性上。** 用 `:hover`、`:focus-visible`、`[aria-selected]`、`[data-state]`、`[data-size]` 驱动样式，禁止发明 `.is-active` 这类与真实状态无关的类名。
4. **不新增档位。** 需要新值时，先证明现有阶梯无法表达，并且该值会被复用三次以上。

## 2. 颜色

三层结构，组件只能碰第三层。

| 层 | 例子 | 谁能用 |
| --- | --- | --- |
| 原始色 | `--v2-grey-300`、`--v2-red-800`、`--v2-alpha-dark-8` | 只有 `styles/tokens/theme.css` |
| 语义色 | `--v2-text-text-base`、`--v2-background-bg-layer-02`、`--v2-state-fg-danger` | 所有组件 |
| 组件变量 | `--menu-v2-fg`、`--composer-code-block-surface` | 同组件的样式表内部 |

语义色族：

- 背景 `--v2-background-bg-*`：`base` 画布、`layer-01…04` 依次抬升、`inverse`、`contrast`、`accent`。
- 文字 `--v2-text-text-*`：`base` 主要、`muted` 次要、`faint` 弱化、`inverse` 反色、`accent`。
- 图标 `--v2-icon-icon-*`：与文字同构。
- 边框 `--v2-border-border-*`：`muted`、`base`、`strong`、`focus`。
- 叠加 `--v2-overlay-simple-overlay-*`：`hover`、`pressed`、`scrim`。悬停/按下底片用它，不要写 `rgba(0,0,0,.04)`。
- 状态 `--v2-state-{bg,fg,border}-{success,warning,danger,info}` 成组使用，不要混搭。

禁止在组件里出现 `rgba()`、`#rrggbb`、`hsl()` 字面量。需要新透明度时用 `color-mix(in srgb, var(--v2-grey-1100) 8%, transparent)` 这类基于已有色的写法，而不是新造一个颜色。

> 现存 165 处组件内字面颜色尚未清理，主要分布在 `app/src/shell/replica/replica.css`（51）、`session-ui/src/components/markdown.css`（22）、`gui-plugins/src/ssh/ssh.css`（12）。这些位置多数只在浅色下正确，替换时必须逐处确认深色表现。

## 3. 材质：浮层只有一种配方

任何浮在内容之上的表面——弹窗、菜单、下拉、Popover、Popover 内的列表、Tooltip、Toast、浮动工具条、悬浮卡片——统一使用：

```css
background: var(--v2-material-surface-strong);
backdrop-filter: var(--v2-material-blur-thick);
-webkit-backdrop-filter: var(--v2-material-blur-thick);
border-radius: var(--radius-popover);
box-shadow: var(--v2-elevation-overlay);      /* 菜单/下拉用 --v2-elevation-floating */
```

- `surface-strong` = 底色 64% 不透明，为的是压在彩色/高对比内容上仍可读。
- `surface`（72%）= 只给**非浮层**的大面积半透明容器用，浮层不用。
- `blur-thick` = `blur(30px) saturate(180%)`；`blur-regular` 只给大面积背景层用。
- 遮罩层用 `--v2-overlay-simple-overlay-scrim` + `blur(6px)`，不要自定义模糊强度。

**卡片不适用这一节。** 静态卡片、列表容器、代码块是实色表面，用 `--v2-background-bg-layer-0x` 或 `var(--v2-material-surface)`，不加模糊、不加浮层阴影。

## 4. 圆角

五档 + 胶囊。档位由元素的**角色和高度**共同决定，不是逐处拍脑袋。

| token | 值 | 用途 |
| --- | --- | --- |
| `--radius-xs` | 4px | 行内小元素：标签底、状态底、缩略图、代码片段 |
| `--radius-sm` | 6px | 小控件内部块、小按钮内层 |
| `--radius-md` | 8px | **默认控件**：按钮、图标按钮、菜单行、列表行、下拉选项、标签页 |
| `--radius-lg` | 12px | **小输入与容器**：输入框、搜索框、下拉选择框、卡片、面板、代码块 |
| `--radius-xl` | 12px | Tailwind `rounded-xl` 兼容别名，与 `--radius-lg` 同值，不得引入新视觉 |
| `--radius-2xl` | 24px | **大输入容器**：composer 卡片、空状态 prompt，以及高度 ≥ 40px 的输入容器 |
| `--radius-popover` | 12px | 浮层外壳（见第 3 节） |
| `--radius-pill` | 999px | 胶囊，白名单见下 |

胶囊白名单，仅限这些：

- 圆形身份元素：头像、头像角标、状态点、来源图标、步骤序号、语音角标。
- 开关轨道与滑块、单选/复选的圆点。
- 进度条轨道与填充、分段指示、滚动条、滚动视图滑块、resize handle、移动端抽屉把手。
- 徽标、标签、计数、芯片。
- 发送按钮（圆形 28×28）。

**不合法**：普通按钮、图标按钮、菜单行、下拉选项、导航项、列表行、标签页、对话框按钮。这些一律 `--radius-md`。宽度大于高度三倍的行状元素禁止胶囊。

**输入框按高度分两档。**

- 高度 24–36px 的独立输入框、搜索框、下拉触发器：`--radius-lg`（12px）。它们离半高很近，再大就会被浏览器截成胶囊。
- 高度 ≥ 40px 的大输入容器（composer 卡片、空状态 prompt、多行编辑卡）：`--radius-2xl`（24px）。圆角绝对值够大，才有图里那种"厚实又柔和"的观感。

判定方式是量高度，不是看它叫什么。composer 收起成单行时也保持 `--radius-2xl`，靠 150ms `border-radius` 过渡，不要切成胶囊——单行胶囊是旧方案，已废弃。例外只有行内重命名（`inline-input`）保持 `--radius-md`，它贴在行里，放大后会把行撑变形。

**圆形一律写 `var(--radius-pill)`，不写 `50%`。** 宽高相等的元素上两者等价，但 `50%` 是裸值，会让下一个读者误以为这里可以自由取值；唯一例外是 `glow-orb.css` 的椭圆光晕。

**私有圆角变量只是别名。** 每个区域可以有自己命名的圆角变量（`--radius-control`、`--settings-radius-md`、`--command-palette-radius-row` …），但赋值必须指向上面五档之一，不得写像素字面量，也不得自己造新档。现有命名区域已全部改为引用全局档位。

## 5. 阴影

只用四档，不写 `box-shadow` 字面量：

- `--v2-elevation-elements` 半个像素的贴地感，用于可交互元素。
- `--v2-elevation-raised` 卡片抬升。
- `--v2-elevation-floating` 菜单、下拉、Popover、悬浮工具条。
- `--v2-elevation-overlay` 模态弹窗、Toast。

内阴影只用于描边（第 6 节）。多层阴影已经在 token 里组合完毕，组件不要自己拼。

## 6. 描边

统一使用内描边，不额外占盒模型：

```css
box-shadow: inset 0 0 0 0.5px var(--v2-border-border-muted);
```

- 常规分隔：`--v2-border-border-muted` 或 `--v2-border-border-base`。
- 强调边界：`--v2-border-border-strong`。
- 禁止 `border: 1px solid rgba(...)` 作为装饰；`border` 只用于真正需要占据布局空间的场景（输入框、表格），且颜色取 `--v2-border-border-*`。

## 7. 间距与尺寸

- 基准单位 `--spacing` = 4px。所有 padding、margin、gap 取 4 的倍数；小于 4 的只允许 `1px`、`2px`、`0.5px` 这类描边/微调值。
- 控件高度：32 / 30 / 26 / 22 / 20。按钮用 26（small）、30（normal）、32（large）。
- 图标尺寸：12 / 14 / 16 / 20。图标按钮容器不小于 20×20。
- 圆角与高度成对：24 以下高度用 `--radius-sm` 到 `--radius-md`，28 以上用 `--radius-md`。

## 8. 字号与行高

字号只有这些值，中间不留小数：

| 值 | 用途 |
| --- | --- |
| 11px | 极小标注、角标、时间戳、键位 |
| 12px | 次要文本、按钮、菜单项、说明 |
| 13px | 正文与界面主字号 |
| 14px | 强调正文、标题 |
| 15px | 长文本输入（composer）与说明段落 |
| 16px | 小节标题 |
| 18px | 页面标题 |
| 20px | 大标题 |
| 24px | 展示级数字/图标 |
| 30px | 空状态或品牌级大字号，全客户端仅一处 |

唯一豁免：14px 以下的圆形角标（单字符标记）可低于 11px（现用 8px）。

行高与字号配对，只用这几个值：14、16、18、20、22、24、28。

- 11/12px 文字配 16 或 18。
- 13px 配 18 或 20。
- 14/15px 配 20 或 22。
- 16px 以上配 24 或 28。

命名 token（`--font-size-x-small` 等）可用，但语义以本表为准；新增字号必须先进本表。

## 9. 动效

时长只有六个值：`85ms` `120ms` `150ms` `200ms` `240ms` `480ms`（`0ms` 用于关闭过渡）。

- 85ms：按下、悬停即时反馈。
- 120ms：颜色、背景、透明度过渡。
- 150ms：展开、位移。
- 200ms：浮层进出、淡入淡出。
- 240ms：较大的布局位移。
- 480ms：入场大动画。

缓动：

- 通用 `cubic-bezier(0.22, 1, 0.36, 1)`。
- 简单淡入淡出 `ease-out`。

300ms 以上只允许用于骨架屏、加载、呼吸类循环动画，且必须在 `prefers-reduced-motion: reduce` 下停止。

## 10. 组件

**按钮** `[data-component="button-v2"]`：圆角 `--radius-md`，高度 26/30/32，字号 12px，行高 20px。变体只改颜色与图标，**不改圆角、不改高度**。

按钮的场景分工，按“这屏最想让用户点哪个”判定，不是按外观喜好选：

| 变体 | 场景 | 用量锚点 |
| --- | --- | --- |
| `submit` | 表单提交的唯一主操作：发送消息、对话框确定、保存。**每个视图最多一个** | 21 |
| `contrast` | 一般强调动作，与 `submit` 同外观（深底浅字）。不需要表单语义时用它：空状态主按钮、标题栏紧凑主按钮 | 39 |
| `neutral` | 默认次级动作：取消、返回、关闭、卡片内操作。白底 + 0.5px 描边 | 138 |
| `outline` | 需要更明确边界但没有填充时。用于可反复出现的动作，替代 `neutral` 的纸面感 | 5 |
| `ghost` | 无底色，悬停才出底。列表行内、工具栏、可以重复出现的文字动作 | 55 |
| `ghost-muted` | 比 `ghost` 更弱，图标默认 muted 色。不抢注意力的图标按钮：标题栏、行尾、卡片角 | 127 |
| `ghost-faint` | 最弱，纯装饰性图标，不承载主要动作 | 3 |
| `ghost-danger` | 行内破坏性动作：菜单项、列表行删除。不弹确认 | 5 |
| `danger` | 破坏性动作的最终确认：删除对话框的确认键 | 8 |
| `warning` | 不可逆但非删除：重置、覆盖、断开 | — |
| `loading` | 不是颜色变体，是禁用交互的加载态。**必须与原变体叠用**，单独用会丢失语义 | — |

判定规则：

1. 先问“这屏想让用户点哪个”。答案只许一个，用它 `submit` 或 `contrast`。
2. 其余按钮降到 `neutral`（有边界的次要动作）或 `ghost` / `ghost-muted`（无边界）。
3. 同一行、同一组按钮高度必须一致，`data-size` 取同一个值。
4. 纯图标一律用 `icon-button-v2`，不要 `button-v2` + 只有图标。
5. 菜单行、下拉项、列表行不是按钮，不要塞 `button-v2` 进去，用 `menu-v2-item` 或行样式。
6. 一个视图里实心按钮最多一个。实心旁边放 `neutral` 或 `ghost`，绝不放第二个实心。
7. `danger` 只在确认对话框里出现，`ghost-danger` 只在行内出现。两者不能互换。

尺寸：

- `small`（26）：表格行、工具栏、密集列表、对话框底部的小动作。
- `normal`（30）：对话框底部、设置行、大多数表单。
- `large`（32）：空状态主按钮、首次使用引导、唯一的页级动作。

**图标按钮** `[data-component="icon-button-v2"]`：圆角 `--radius-md`，容器 20/24/28，图标居中，无可见焦点环。

**输入框** `[data-component="text-input-v2"]`：小尺寸，圆角 `--radius-lg`（12px），高度 24/32，保留焦点环。搜索框同样是 `--radius-lg`，不许做成胶囊——它必须和同一行其它输入框、下拉框对齐。命令面板、新会话位置选择器、设置页搜索、模型卡片的搜索框都按这个走。

**composer / 大输入卡片**：圆角 `--radius-2xl`（24px）。卡片的填充、边缘、阴影画在同一个 wrapper 上，内部 `[data-component="composer"]` 用 `border-radius: inherit`，不要在内部再写一次圆角。单行形态（`--radius-composer-single-line`）同样是 24px，不要退回胶囊。

**下拉选择** `[data-component="select-v2"]` 的触发器与输入框同档 `--radius-lg`，因为它外观上就是一个输入框；选项列表里的行仍是 `--radius-md`。

**卡片**：实色背景 + `--radius-lg` + `--v2-elevation-raised` 或内描边。不加模糊。

**菜单/下拉**：容器 `surface-strong` + `radius-popover` + `elevation-floating`；行 `--radius-md`，高度 30 或 26，悬停用 `--v2-overlay-simple-overlay-hover`。

**弹窗**：遮罩 `scrim` + `blur(6px)`；容器 `surface-strong` + `radius-popover` + `elevation-overlay`；内部区块圆角不得大于外壳。

**Toast**：与弹窗同配方，`radius-popover`。

**Tooltip**：`surface-strong` + `radius-popover`，不留胶囊。

## 11. 状态

- 悬停：`--v2-overlay-simple-overlay-hover`；按下：`--v2-overlay-simple-overlay-pressed`。
- 选中：使用对应的 `[aria-selected="true"]`、`[aria-current]`、`[data-selected]`，并同时改变文字色与背景，不要只改背景。
- 禁用：`opacity: 0.4` 或 `--v2-text-text-faint`，不加额外边框。
- 危险操作：`--v2-state-fg-danger` 文字 + `--v2-state-bg-danger` 底。
- 产品决定：控件不画焦点环，只有文本输入保留；键盘焦点仍必须可见地移动。

## 12. 降级

- `prefers-reduced-transparency: reduce`：模糊置为 `none`，`surface` 与 `surface-strong` 切换到不透明孪生 `--v2-material-surface-opaque` / `--v2-material-surface-strong-opaque`。已在 `packages/ui/src/styles/base.css` 全局实现，新加的浮层只要用 token 就自动生效。
- `prefers-reduced-motion: reduce`：所有 `transition` / `animation` 归零或改为瞬时，循环动画必须停止。
- `forced-colors`：依赖内描边而非背景色表达边界。

## 13. 提交前检查

- [ ] 没有新增 `border-radius` 字面量，没有新增 `9999px`。
- [ ] 没有新增 `font-size` / `line-height` 字面量超出第 8 节的表。
- [ ] 浮层用了 `surface-strong` + `blur-thick` + `radius-popover`。
- [ ] 卡片没有加模糊。
- [ ] 按钮和行状元素不是胶囊。
- [ ] 颜色取自语义 token，没有 `rgba()` / `#hex`。
- [ ] 阴影取自四档 token。
- [ ] 动效时长属于第 9 节。
- [ ] 在 Electron 客户端 `bun run dev:desktop` 里实际看过浅色与深色。

## 14. 已知未完成

1. 组件内 165 处字面颜色（`replica.css` 51、`markdown.css` 22、`ssh.css` 12 为主）待逐处替换，需同时验证深色。
2. `--v2-text-text-*` 这类双前缀命名尚未重命名，属于历史遗留，不影响本规范执行。
3. 间距仍有大量非 4 倍数的微调值（`5px`、`7px`、`9px`），未逐处统一。

已完成的收敛（本次）：全部 CSS 圆角与字号改为引用 token 或收敛到阶梯；浮层统一 `surface-strong` + `blur-thick` + `radius-popover`；`replica` / `settings` / `spotlight` / 命令面板 / 附件缩略图等私有圆角变量全部指向全局档位；动效时长收敛到 85/120/150/200/240/480ms；TSX 内的 `text-[…px]`、`leading-[…px]`、`rounded-full` 已按本规范校正。
