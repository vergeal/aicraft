/**
 * 确定性重放引擎：读模板 + 档案 + 本次请求，在浏览器里按步骤执行。
 * 不做任何判断——判断全在 YAML 里；只有三种硬信号会打断执行并上报。
 */
import { BrowserRuntime } from "@aicraft/plugin-webwright/browser"
import { Database } from "bun:sqlite"
import { spawn, spawnSync } from "node:child_process"
import { existsSync } from "node:fs"
import { homedir, platform } from "node:os"
import { join } from "node:path"

export type Event =
  | { t: "run.start"; template: string }
  | { t: "run.enter"; via: "reuse" | "sso" | "page" }
  | { t: "step.start"; id: string }
  | { t: "step.done"; id: string; ms: number; detail?: unknown }
  | { t: "step.skip"; id: string; why: string }
  | { t: "run.reset"; reason: string; count: number }
  | { t: "needs_human"; id: string; code: Code; detail: unknown }
  | { t: "done"; elapsed: number }

export type Code =
  | "LOCATOR_MISMATCH"
  | "FIELD_AMBIGUOUS"
  | "UNKNOWN_DIALOG"
  | "PAGE_UNAVAILABLE"
  | "NEED_LOGIN"
  | "SUBMIT_REJECTED"

export type Drive = ReturnType<typeof BrowserRuntime.create>

/** 三种硬信号之外的一切都由引擎自己吃掉。 */
export class NeedsHuman extends Error {
  constructor(
    readonly code: Code,
    readonly step: string,
    readonly detail: unknown = {},
  ) {
    super(`${code}@${step}`)
  }
}

type Scope = Record<string, unknown>

function resolve(value: unknown, scope: Scope): unknown {
  if (typeof value !== "string") return value
  const match = /^\$\{([^}]+)\}$/u.exec(value)
  if (!match) return value
  return match[1]!.split(".").reduce<unknown>((node, key) => (node as Scope | undefined)?.[key], scope)
}

function scopeOf(template: Scope, profile: Scope, request: Scope) {
  return { profile, request, template }
}

/** 页面里共用的小工具，拼在每段脚本前面。 */
const PRELUDE = `
const items = () => Array.from(document.querySelectorAll('.dosm-form-item'));
const labelOf = (it) => (it.querySelector('.dosm-form-item-label')?.textContent || '').trim();
const byLabel = (t) => items().find((it) => labelOf(it) === t);
const setValue = (el, v) => {
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
  setter.call(el, v);
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
};
// 固定间隔轮询条件，不用 sleep，也不按 DOM 变化逐次触发：整表重渲染会产生上万次
// mutation，每次都跑一遍全表检查等于给渲染再加一层负担，反而把主线程占满。
// 150ms 的检测延迟对秒级操作无感，超时兜底照旧。
const waitFor = (fn, maxMs = 8000) =>
  new Promise((resolve) => {
    // 同上：上一次被掐断的运行会在页面里留下停不掉的定时器。
    clearInterval(window.__itsmWaitPoll);
    clearTimeout(window.__itsmWaitTimer);
    let timer;
    let poll;
    const done = (value) => {
      clearTimeout(timer);
      clearInterval(poll);
      resolve(value);
    };
    const check = () => {
      try {
        const hit = fn();
        if (hit !== undefined && hit !== null && hit !== false) done(hit);
      } catch {
        // 页面正在重建时查询会抛错，等下一次检查即可。
      }
    };
    poll = window.__itsmWaitPoll = setInterval(check, 150);
    timer = window.__itsmWaitTimer = setTimeout(() => done(undefined), maxMs);
    check();
  });
const no = (err, detail) => ({ err, detail });
// 分页组件的 props 里就有 onShowSizeChange，直接调用；开下拉再点选项既慢又容易点偏。
const pagerOf = (label) => {
  const select = byLabel(label)?.querySelector('.dosm-pagination-page-select');
  if (!select) return null;
  const key = Object.keys(select).find((name) => name.startsWith('__reactFiber$'));
  let fiber = key ? select[key] : null;
  for (let i = 0; i < 15 && fiber; i++) {
    const props = fiber.memoizedProps;
    if (props && 'pageSize' in props && typeof props.onShowSizeChange === 'function') return { props, select };
    fiber = fiber.return;
  }
  return null;
};
// 大表格默认一页看全，省得翻页漏行。
// ITSM 的加载态是插在按钮之间的「Loading...」文字，没有 spin 节点；只看元素一定漏。
// 不能按容器找：这些文字挂在抽屉工具条上，未必在表格附近的那个容器里，一律看全文可见文本。
// 只拼文本节点、跳过 script/style：textContent 会把 bundle 源码也算进来，
// 里面本来就有 "Loading" 字样，会永远判成忙。
const textOf = (root) => {
  const skip = { SCRIPT: 1, STYLE: 1, NOSCRIPT: 1 };
  let out = '';
  const walk = (node) => {
    for (const child of node.childNodes) {
      if (child.nodeType === 3) out += child.nodeValue;
      else if (child.nodeType === 1 && !skip[child.tagName]) walk(child);
    }
  };
  walk(root);
  return out;
};
// 不要用 innerText：它强制整页重排，每 150ms 查一次等于自己把 52 行的表格压死。
// 范围先收在抽屉/弹窗里，找不到才退回全文。
const busy = () => {
  if (
    Array.from(
      document.querySelectorAll('.ant-spin-spinning, .ant-spin-blur, .ant-btn-loading, .dosm-spin-spinning, [aria-busy="true"]'),
    ).some((node) => node.offsetParent !== null)
  )
    return true;
  const scope = document.querySelector('.ant-drawer-content, .dosm-drawer, .ant-modal-content') ?? document.body;
  return /Loading|加载中/u.test(textOf(scope));
};
// 上一次的运行被掐断时，页面里的定时器不会自己停；叠几次就足以把渲染进程拖死。
// 同一个页面只保留一组定时器，新的调用先清掉旧的。
const idle = (limit = 60000) => {
  clearInterval(window.__itsmIdlePoll);
  clearTimeout(window.__itsmIdleTimer);
  return new Promise((resolve) => {
    let streak = 0;
    window.__itsmIdleTimer = setTimeout(() => {
      clearInterval(window.__itsmIdlePoll);
      resolve(false);
    }, limit);
    window.__itsmIdlePoll = setInterval(() => {
      if (busy()) {
        streak = 0;
        return;
      }
      streak++;
      if (streak < 5) return;
      clearInterval(window.__itsmIdlePoll);
      clearTimeout(window.__itsmIdleTimer);
      resolve(true);
    }, 400);
  });
};
const setPageSize = async (label, size) => {
  const want = '每页' + size + '条';
  const hit = await waitFor(() => pagerOf(label) ?? undefined, 15000);
  if (!hit) return no('locator', { pager: label, item: !!byLabel(label) });
  // 判断以组件状态为准：文本只是渲染结果，props.pageSize 才是真相。
  const applied = async () => {
    const now = pagerOf(label);
    return now && Number(now.props.pageSize) === size ? { size: now.select.textContent.trim() } : undefined;
  };
  const already = await applied();
  if (already && !busy()) return { ...already, skipped: true };
  if (!already) hit.props.onShowSizeChange(hit.props.current, size);
  const settled = await waitFor(applied, 20000);
  if (!settled) return no('locator', { pager: want, props: pagerOf(label)?.props.pageSize });
  // 分页只改本地 state，不重拉数据；真正要等的是这一轮渲染/表单重算落地。
  return (await idle()) ? settled : no('locator', { pager: want, loading: true });
};
// 有些按钮被同层遮罩盖住，真实指针点不到；派发完整鼠标序列可以触发同一套处理器。
const tapEvent = (el) => {
  const rect = el.getBoundingClientRect();
  const opts = { bubbles: true, cancelable: true, composed: true, clientX: rect.x + rect.width / 2, clientY: rect.y + rect.height / 2, button: 0 };
  el.dispatchEvent(new PointerEvent('pointerdown', { ...opts, pointerId: 1, isPrimary: true }));
  el.dispatchEvent(new MouseEvent('mousedown', opts));
  el.dispatchEvent(new PointerEvent('pointerup', { ...opts, pointerId: 1, isPrimary: true }));
  el.dispatchEvent(new MouseEvent('mouseup', opts));
  el.dispatchEvent(new MouseEvent('click', opts));
};
`

async function page<T>(drive: Drive, tabID: number, body: string, limit = 60000): Promise<T> {
  const script = `(async () => {${PRELUDE}${body}})()`
  // 页面主线程被它自己的长任务占住时，evaluate 会一直排队；没有超时的话调用方就永远等下去。
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    const result = await Promise.race([
      drive.evaluate(tabID, script),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`page busy: evaluate exceeded ${limit}ms`)), limit)
      }),
    ])
    return result.value as T
  } finally {
    if (timer !== undefined) clearTimeout(timer)
  }
}

type Picked<T> = T | { err: string; detail?: unknown }; 
/**
 * 页面自己在跑长任务（打开抽屉后的整表重渲染、表单重算）时，主线程被占满，
 * 这时候调 setState 或点按钮就是往着火的房子里扔柴火。等连续 10 帧都顺了再动手。
 * rAF 在页面空闲时 16ms 一帧；被长任务卡住时帧间隔会直接飙到几百毫秒。
 */
async function quiet(drive: Drive, tabID: number, limit = 20000) {
  const deadline = Date.now() + limit
  while (Date.now() < deadline) {
    const hit = await page<{ maxGap: number }>(
      drive,
      tabID,
      `
    const maxGap = await new Promise((resolve) => {
      let count = 0, max = 0, prev = performance.now();
      const step = (now) => { max = Math.max(max, now - prev); prev = now; if (++count >= 10) resolve(max); else requestAnimationFrame(step); };
      requestAnimationFrame(step);
    });
    return { maxGap };
  `,
      8000,
    ).catch(() => undefined)
    if (hit && hit.maxGap < 120) return true
  }
  return false
}

function unwrap<T>(step: string, value: Picked<T>): T {
  if (value !== null && typeof value === "object" && "err" in (value as object)) {
    const failure = value as { err: string; detail?: unknown }
    throw new NeedsHuman(failure.err === "option" ? "FIELD_AMBIGUOUS" : "LOCATOR_MISMATCH", step, failure.detail ?? {})
  }
  return value as T
}

type Filled = { value: string }

async function fill(drive: Drive, tabID: number, step: string, label: string, value: string) {
  const result = await page<Filled | { err: string; detail?: unknown }>(
    drive,
    tabID,
    `
    const it = byLabel(${JSON.stringify(label)});
    if (!it) return no('locator', { label: ${JSON.stringify(label)} });
    const input = it.querySelector('input');
    if (!input) return no('locator', { label: ${JSON.stringify(label)}, control: 'input' });
    setValue(input, ${JSON.stringify(value)});
    return { value: input.value };
  `,
  )
  const filled = unwrap(step, result)
  if (filled.value !== value)
    throw new NeedsHuman("FIELD_AMBIGUOUS", step, { label, wanted: value, got: filled.value })
}

async function choose(drive: Drive, tabID: number, step: string, label: string, value: string, kind: "radio" | "checkbox") {
  const result = await page<{ checked: string[] } | { err: string; detail?: unknown }>(
    drive,
    tabID,
    `
    const it = byLabel(${JSON.stringify(label)});
    if (!it) return no('locator', { label: ${JSON.stringify(label)} });
    const cls = ${JSON.stringify(kind === "radio" ? "label.dosm-radio-wrapper" : "label.dosm-checkbox-wrapper")};
    const all = Array.from(it.querySelectorAll(cls));
    const want = ${JSON.stringify(value)};
    const target = all.find((x) => x.innerText.trim() === want);
    if (!target) return no('option', { label: ${JSON.stringify(label)}, wanted: want, options: all.map((x) => x.innerText.trim()) });
    if (!target.querySelector('input').checked) target.click();
    await waitFor(() => target.querySelector('input').checked, 2000);
    const checked = all.filter((x) => x.querySelector('input').checked).map((x) => x.innerText.trim());
    return { checked };
  `,
  )
  const picked = unwrap(step, result)
  if (!picked.checked.includes(value))
    throw new NeedsHuman("FIELD_AMBIGUOUS", step, { label, wanted: value, got: picked.checked })
}

async function checkAll(drive: Drive, tabID: number, step: string, label: string, values: string[]) {
  for (const value of values) await choose(drive, tabID, step, label, value, "checkbox")
}

/**
 * wangEditor（Slate 内核）不认合成事件：execCommand 能改 DOM，但它的模型还是空的，
 * placeholder 会一直压在文字上，提交时这一项算没填。只能真实点进去、真实按键。
 */
async function type(drive: Drive, tabID: number, step: string, label: string, value: string) {
  const spot = unwrap(
    step,
    await page<{ x: number; y: number } | { err: string; detail?: unknown }>(
      drive,
      tabID,
      `
    const it = byLabel(${JSON.stringify(label)});
    if (!it) return no('locator', { label: ${JSON.stringify(label)} });
    const editor = it.querySelector('[contenteditable="true"]');
    if (!editor) return no('locator', { label: ${JSON.stringify(label)}, control: 'richText' });
    if (editor.innerText.trim() === ${JSON.stringify(value)}) return { x: 0, y: 0 };
    editor.scrollIntoView({ block: 'center' });
    const rect = editor.getBoundingClientRect();
    return { x: Math.round(rect.x + rect.width / 2), y: Math.round(rect.y + Math.min(24, rect.height / 2)) };
  `,
    ),
  )
  if (spot.x !== 0) {
    await drive.clickAt(tabID, spot.x, spot.y, {})
    // 先清空旧内容：Slate 里这也只能用按键做。
    await drive.press(tabID, platform() === "darwin" ? "Meta+A" : "Control+A")
    await drive.press(tabID, "Backspace")
    // 一次性插入整段文本。逐字 press 只有 ASCII 键名，中文直接报 Unknown key。
    await drive.insertText(tabID, value)
  }

  const typed = await page<{ text: string; empty: boolean }>(
    drive,
    tabID,
    `
    const it = byLabel(${JSON.stringify(label)});
    const editor = it.querySelector('[contenteditable="true"]');
    const placeholder = it.querySelector('.w-e-text-placeholder');
    return {
      text: editor.innerText.trim(),
      empty: placeholder ? getComputedStyle(placeholder).display !== 'none' : false,
    };
  `,
  )
  // placeholder 还在就说明模型没吃到值，哪怕 DOM 里看着有字。
  if (!typed.text.includes(value) || typed.empty)
    throw new NeedsHuman("FIELD_AMBIGUOUS", step, {
      label,
      wanted: value,
      got: typed.text,
      placeholder: typed.empty,
    })
}

/** 树形下拉：点触发框 → 展开节点 → 点人名 → 收起。 */
async function treeSelect(drive: Drive, tabID: number, step: string, spec: { label: string; expand: string; pick: string }) {
  const opened = await page<{ ok: true } | { err: string; detail?: unknown }>(
    drive,
    tabID,
    `
    const it = byLabel(${JSON.stringify(spec.label)});
    if (!it) return no('locator', { label: ${JSON.stringify(spec.label)} });
    const trigger = it.querySelector('.dosm-dropdown-trigger');
    if (!trigger) return no('locator', { label: ${JSON.stringify(spec.label)}, control: 'treeSelect' });
    trigger.scrollIntoView({ block: 'center' });
    trigger.click();
    return { ok: true };
  `,
  )
  unwrap(step, opened)

  const root = await page<{ nodes: string[] } | { err: string; detail?: unknown }>(
    drive,
    tabID,
    `
    const dropdown = await waitFor(() =>
      Array.from(document.querySelectorAll('.dosm-dropdown')).find((d) => d.offsetParent !== null && d.querySelector('.dosm-tree')),
    );
    if (!dropdown) return no('locator', { dropdown: 'dosm-dropdown' });
    const nodes = Array.from(dropdown.querySelectorAll('.dosm-tree-treenode')).map((n) => n.innerText.replace(/\\s+/g, ' ').trim());
    return { nodes };
  `,
  )
  const tree = unwrap(step, root)

  unwrap(
    step,
    await page<{ ok: true } | { err: string; detail?: unknown }>(
      drive,
      tabID,
      `
    const dropdown = Array.from(document.querySelectorAll('.dosm-dropdown')).find((d) => d.offsetParent !== null && d.querySelector('.dosm-tree'));
    if (!dropdown) return no('locator', { dropdown: 'dosm-dropdown' });
    const root = Array.from(dropdown.querySelectorAll('.dosm-tree-treenode')).find((n) => n.innerText.includes(${JSON.stringify(spec.expand)}));
    if (root) tapEvent(root.querySelector('.dosm-tree-switcher'));
    const target = await waitFor(() =>
      Array.from(dropdown.querySelectorAll('.dosm-tree-treenode'))
        .find((n) => n.innerText.trim() === ${JSON.stringify(spec.pick)}),
    );
    if (!target) return no('option', { wanted: ${JSON.stringify(spec.pick)}, nodes: ${JSON.stringify(tree.nodes)} });
    tapEvent(target.querySelector('.dosm-tree-node-content-wrapper') ?? target);
    const applied = await waitFor(() => {
      const item = byLabel(${JSON.stringify(spec.label)});
      const text = item.querySelector('.dosm-form-item-control-input-content').innerText.replace(/\\s+/g, ' ').trim();
      return text.includes(${JSON.stringify(spec.pick)}) ? text : undefined;
    }, 3000);
    if (!applied) return no('option', { wanted: ${JSON.stringify(spec.pick)}, nodes: ${JSON.stringify(tree.nodes)} });
    return { ok: true };
  `,
    ),
  )

  const closed = await page<{ value: string } | { err: string; detail?: unknown }>(
    drive,
    tabID,
    `
    const it = byLabel(${JSON.stringify(spec.label)});
    const field = it.querySelector('.dosm-form-item-control-input-content').innerText.replace(/\\s+/g, ' ').trim();
    tapEvent(it.querySelector('.dosm-dropdown-trigger'));
    return { value: field };
  `,
  )
  const settled = unwrap(step, closed)
  if (!settled.value.includes(spec.pick))
    throw new NeedsHuman("FIELD_AMBIGUOUS", step, { label: spec.label, wanted: spec.pick, got: settled.value })
}

type Condition = { column: string; op: string; keyword: string }

/** 关联数据：开弹窗 → 开筛选 → 逐条件填 → 全选 → 关弹窗 → 校验回填。 */
async function relate(
  drive: Drive,
  tabID: number,
  step: string,
  spec: { label: string; open: string; conditions: Condition[]; matchLogic: string; confirmText: string; modalTitle: string },
) {
  const opened = await page<{ total?: string } | { err: string; detail?: unknown }>(
    drive,
    tabID,
    `
    const area = document.querySelector('.com-TABLE_FORM');
    if (!area) return no('locator', { tableForm: true });
    // 表格里已有资源说明这是上一次运行留下的，累加会算错，先停下来。
    const existing = Number((area.innerText.match(/共\\s*(\\d+)\\s*条/) || [])[1] ?? 0);
    if (existing > 0) return no('conflict', { existing });
    const buttons = Array.from(area.querySelectorAll('button')).filter((b) => b.innerText.trim() === ${JSON.stringify(spec.open)});
    // 表格工具栏上的按钮和某个表单项里的同名按钮长得不一样，只有工具栏那个能开弹窗。
    const button = buttons.find((b) => b.className.includes('dosm-btn')) ?? buttons[0];
    if (!button) return no('locator', { button: ${JSON.stringify(spec.open)} });
    const modal = () =>
      Array.from(document.querySelectorAll('.ant-modal-wrap')).find(
        (x) => getComputedStyle(x).display !== 'none' && x.innerText.includes(${JSON.stringify(spec.modalTitle)}),
      );
    // 页面刚导航完，工具栏按钮的 React 事件可能还没绑上，点了没反应；换着方式再点。
    // 已经开了就别再点，第二下会把弹窗关掉。
    const seen = [];
    for (let attempt = 1; attempt <= 5 && !modal(); attempt++) {
      if (attempt === 2) button.click();
      else tapEvent(button);
      await waitFor(() => (modal() ? true : undefined), 2000);
      seen.push({
        attempt,
        wraps: Array.from(document.querySelectorAll('.ant-modal-wrap'))
          .filter((x) => getComputedStyle(x).display !== 'none')
          .map((x) => (x.querySelector('.ant-modal-title')?.innerText ?? '').slice(0, 24)),
      });
    }
    // 弹窗出来了还要等表格把条数算出来，不然筛选前拿不到基线。
    const hit = await waitFor(
      () => {
        const found = modal();
        return found && /共\\s*\\d+\\s*条/.test(found.innerText) ? found : undefined;
      },
      10000,
    );
    if (!hit) return no('locator', { modal: ${JSON.stringify(spec.modalTitle)}, opened: modal() !== undefined, seen });
    return { total: (hit.innerText.match(/共\\s*(\\d+)\\s*条/) || [])[1] };
  `,
  )
  const before = unwrap(step, opened) as unknown as { total?: string }

  const filterButton = unwrap(
    step,
    await page<{ ok: true; attempt: number } | { err: string; detail?: unknown }>(
      drive,
      tabID,
      `
    const modal = await waitFor(() => Array.from(document.querySelectorAll('.ant-modal-wrap')).find((x) => getComputedStyle(x).display !== 'none' && x.innerText.includes(${JSON.stringify(spec.modalTitle)})));
    if (!modal) return no('locator', { modal: ${JSON.stringify(spec.modalTitle)} });
    const button = Array.from(document.querySelectorAll('button')).find((b) => b.offsetParent !== null && b.innerText.trim() === '筛选');
    if (!button) return no('locator', { button: '筛选' });
    const opened = () => Array.from(document.querySelectorAll('.ant-modal-title')).some((x) => x.innerText.trim() === '筛选条件');
    // 弹窗刚出现时按钮的事件偶发未绑定，第一次没开就再点一次。
    for (let attempt = 1; attempt <= 3; attempt++) {
      tapEvent(button);
      const hit = await waitFor(opened, 1500);
      if (hit) return { ok: true, attempt };
    }
    return no('locator', { panel: '筛选条件' });
  `,
    ),
  )
  unwrap(step, filterButton)

  unwrap(
    step,
    await page<{ ok: true } | { err: string; detail?: unknown }>(
      drive,
      tabID,
      `
    const panel = await waitFor(() => Array.from(document.querySelectorAll('.ant-modal')).find((x) => x.querySelector('.ant-modal-title')?.innerText.trim() === '筛选条件'));
    if (!panel) return no('locator', { panel: '条件组1' });
    return { ok: true };
  `,
    ),
  )

  for (const [index, condition] of spec.conditions.entries()) {
    if (index > 0) {
      // 新增条件是点上一行的「或」，不是点「+」。
      const point = await page<{ x: number; y: number } | { err: string; detail?: unknown }>(
        drive,
        tabID,
        `
        const panel = Array.from(document.querySelectorAll('.ant-modal')).find((x) => x.querySelector('.ant-modal-title')?.innerText.trim() === '筛选条件');
    if (!panel) return no('locator', { panel: true });
        const rows = Array.from(panel.querySelectorAll('.circle-btn')).filter((e) => e.offsetParent !== null);
        const or = rows.find((b) => b.innerText.trim() === '或');
        if (!or) return no('locator', { or: true });
        const rect = or.getBoundingClientRect();
        return { x: Math.round(rect.x + rect.width / 2), y: Math.round(rect.y + rect.height / 2) };
      `,
      )
      const spot = unwrap(step, point)
      await drive.clickAt(tabID, spot.x, spot.y, {})
    }

    const cascader = await page<{ x: number; y: number } | { err: string; detail?: unknown }>(
      drive,
      tabID,
      `
      const panel = Array.from(document.querySelectorAll('.ant-modal')).find((x) => x.querySelector('.ant-modal-title')?.innerText.trim() === '筛选条件');
    if (!panel) return no('locator', { panel: true });
      const fields = Array.from(panel.querySelectorAll('.ant-cascader')).filter((e) => e.offsetParent);
      const target = fields[${index}];
      if (!target) return no('locator', { condition: ${index} });
      // 条件一多面板会滚，量之前先把它滚进视口，否则点到的坐标是空的。
      target.scrollIntoView({ block: 'center' });
      const rect = target.getBoundingClientRect();
      return { x: Math.round(rect.x + rect.width / 2), y: Math.round(rect.y + rect.height / 2) };
    `,
    )
    const rect = unwrap(step, cascader)
    // 级联菜单只认真实指针事件。
    await drive.clickAt(tabID, rect.x, rect.y, {})

    const picked = await page<{ ok: true } | { err: string; detail?: unknown }>(
      drive,
      tabID,
      `
      const dropdown = await waitFor(() => {
        const all = Array.from(document.querySelectorAll('.ant-select-dropdown, .ant-cascader-menus')).filter((e) => e.offsetParent !== null);
        return all[all.length - 1];
      });
      if (!dropdown) return no('locator', { dropdown: 'cascader' });
      const option = Array.from(dropdown.querySelectorAll('li')).find((l) => l.innerText.trim() === ${JSON.stringify(condition.column)});
      if (!option) return no('option', { wanted: ${JSON.stringify(condition.column)} });
      option.click();
      await waitFor(() => !Array.from(document.querySelectorAll('.ant-cascader-menus')).some((e) => e.offsetParent !== null), 2000);
      return { ok: true };
    `,
    )
    unwrap(step, picked)

    const judge = await page<{ ok: true } | { err: string; detail?: unknown }>(
      drive,
      tabID,
      `
      const panel = Array.from(document.querySelectorAll('.ant-modal')).find((x) => x.querySelector('.ant-modal-title')?.innerText.trim() === '筛选条件');
    if (!panel) return no('locator', { panel: true });
      const selects = Array.from(panel.querySelectorAll('.ant-select')).filter((e) => e.offsetParent);
      const current = selects[selects.length - 1];
      (current.querySelector('.ant-select-selection') ?? current.querySelector('.ant-select-selector')).click();
      const dropdown = await waitFor(() => {
        const all = Array.from(document.querySelectorAll('.ant-select-dropdown')).filter((e) => e.offsetParent !== null);
        return all[all.length - 1];
      });
      if (!dropdown) return no('locator', { dropdown: 'judge' });
      const option = Array.from(dropdown.querySelectorAll('.ant-select-dropdown-menu-item')).find((l) => l.innerText.split('\\n')[0].trim() === ${JSON.stringify(condition.op)});
      if (!option) return no('option', { wanted: ${JSON.stringify(condition.op)} });
      option.click();
      await waitFor(() => !Array.from(document.querySelectorAll('.ant-select-dropdown')).some((e) => e.offsetParent !== null), 2000);
      return { ok: true };
    `,
    )
    unwrap(step, judge)

    const typed = await page<{ ok: true } | { err: string; detail?: unknown }>(
      drive,
      tabID,
      `
      const panel = Array.from(document.querySelectorAll('.ant-modal')).find((x) => x.querySelector('.ant-modal-title')?.innerText.trim() === '筛选条件');
    if (!panel) return no('locator', { panel: true });
      const inputs = Array.from(panel.querySelectorAll('input')).filter((i) => i.placeholder === '请输入参数');
      const input = inputs[${index}];
      if (!input) return no('locator', { param: ${index} });
      setValue(input, ${JSON.stringify(condition.keyword)});
      return { ok: true };
    `,
    )
    unwrap(step, typed)
  }

  const filtered = await page<{ x: number; y: number; panel: string } | { err: string; detail?: unknown }>(
    drive,
    tabID,
    `
    const buttons = Array.from(document.querySelectorAll('button')).filter((b) => b.offsetParent && b.innerText.trim() === '确定');
    const panel = Array.from(document.querySelectorAll('.ant-modal-title')).find((x) => x.innerText.trim() === '筛选条件')?.closest('.ant-modal');
    const confirm = buttons.find((b) => b.closest('.ant-modal')?.querySelector('.ant-modal-title')?.innerText.trim() === '筛选条件');
    if (!confirm) return no('locator', { confirm: '筛选条件' });
    const rect = confirm.getBoundingClientRect();
    return {
      x: Math.round(rect.x + rect.width / 2),
      y: Math.round(rect.y + rect.height / 2),
      panel: panel ? panel.innerText.replace(/\\s+/g, ' ').slice(0, 400) : '',
    };
  `,
  )
  const confirmAt = unwrap(step, filtered) as unknown as { x: number; y: number; panel: string }
  await drive.clickAt(tabID, confirmAt.x, confirmAt.y, {})

  // 筛选没生效时条数还是原来的：等它变；不变就把面板内容带出来，别把整张表回填进去。
  const applied = await page<{ total: string } | { err: string; detail?: unknown }>(
    drive,
    tabID,
    `
    const modal = () => Array.from(document.querySelectorAll('.ant-modal-wrap')).find((x) => getComputedStyle(x).display !== 'none' && x.innerText.includes(${JSON.stringify(spec.modalTitle)}));
    const total = await waitFor(() => {
      const found = modal();
      const current = found && found.innerText.match(/共\\s*(\\d+)\\s*条/);
      return current && current[1] !== ${JSON.stringify(String(before.total ?? ""))} ? current[1] : undefined;
    }, 15000);
    if (!total) return no('locator', { filter: 'no-effect', panel: ${JSON.stringify(confirmAt.panel)} });
    return { total };
  `,
  )
  const filteredTotal = unwrap(step, applied) as unknown as { total: string }

  const selected = await page<{ ok: true; total: string } | { err: string; detail?: unknown }>(
    drive,
    tabID,
    `
    const modal = await waitFor(() => Array.from(document.querySelectorAll('.ant-modal-wrap')).find((x) => getComputedStyle(x).display !== 'none' && x.innerText.includes(${JSON.stringify(spec.modalTitle)})));
    const head = modal.querySelector('thead input[type=checkbox]');
    if (!head) return no('locator', { selectAll: true });
    if (!head.checked) head.click();
    await waitFor(() => modal.querySelectorAll('tbody input[type=checkbox]:checked').length > 0, 5000);
    const buttons = Array.from(document.querySelectorAll('button')).filter((b) => b.offsetParent && b.innerText.trim() === ${JSON.stringify(spec.confirmText)});
    const confirm = buttons.find((b) => b.closest('.ant-modal')?.querySelector('.ant-modal-title')?.innerText.trim()?.includes(${JSON.stringify(spec.modalTitle)}));
    if (!confirm) return no('locator', { confirm: ${JSON.stringify(spec.modalTitle)} });
    const rect = confirm.getBoundingClientRect();
    confirm.click();
    return { ok: true, total: (modal.innerText.match(/共\\s*(\\d+)\\s*条/) || [])[1] };
  `,
  )
  unwrap(step, selected)

  const filled = await page<{ total: string } | { err: string; detail?: unknown }>(
    drive,
    tabID,
    `
    const area = document.querySelector('.com-TABLE_FORM');
    const total = await waitFor(() => {
      const current = area.innerText.match(/共\\s*(\\d+)\\s*条/);
      return current && current[1] !== '0' ? current[1] : undefined;
    }, 20000);
    if (!total) return no('locator', { filled: 0 });
    return { total };
  `,
  )
  const result = unwrap(step, filled) as unknown as { total: string }
  return { filtered: filteredTotal.total, filled: result.total }
}

export async function run(input: {
  template: Record<string, any>
  profile: Record<string, any>
  request: Record<string, any>
  options?: Record<string, unknown>
  emit?: (event: Event) => void
}): Promise<Event[]> {
  const events: Event[] = []
  const emit = (event: Event) => {
    events.push(event)
    input.emit?.(event)
  }
  const started = Date.now()
  const scope = scopeOf(input.template, input.profile, input.request)
  const template = input.template
  emit({ t: "run.start", template: String(template.id) })

  const configured = input.options?.cdp
  const cdp = typeof configured === "string" ? configured : await ensureBrowser(emit)
  if (cdp === undefined) return events
  const drive = BrowserRuntime.create({ ...input.options, cdp } as never)
  try {
    const target = await ensurePage(template, input.profile, drive, emit).catch((error: unknown) => {
      emit({
        t: "needs_human",
        id: "page",
        code: "PAGE_UNAVAILABLE",
        detail: { message: error instanceof Error ? error.message : String(error) },
      })
      return undefined
    })
    if (target === undefined) return events
    const tab = target

    // 阶段 1 只填基本信息；guard.stopBeforeSubmit 为真时停在提交前。
    // only 用于单独重跑某个阶段（例如已经提交过，只补阶段 2）。
    const only = typeof input.options?.only === "string" ? input.options.only : undefined
    const stopBeforeSubmit = template.guard?.stopBeforeSubmit === true
    for (const stage of template.stages as Array<Record<string, any>>) {
      if (only ? stage.id !== only : stopBeforeSubmit && stage.id !== "create") continue
      for (const step of stage.steps as Array<Record<string, any>>) {
        emit({ t: "step.start", id: String(step.id) })
        const at = Date.now()
        try {
          // 上一步的整表重渲染还没跑完就动手，会把页面和脚本一起拖死。
          await quiet(drive, tab)
          const detail = await execute(drive, tab, String(step.id), step, scope)
          emit({ t: "step.done", id: String(step.id), ms: Date.now() - at, detail })
        } catch (error) {
          if (error instanceof NeedsHuman) {
            emit({ t: "needs_human", id: error.step, code: error.code, detail: error.detail })
            return events
          }
          emit({
            t: "needs_human",
            id: String(step.id),
            code: "LOCATOR_MISMATCH",
            detail: { message: error instanceof Error ? error.message : String(error) },
          })
          return events
        }
      }
    }
    emit({ t: "done", elapsed: Date.now() - started })
    return events
  } finally {
    await drive.dispose()
  }
}

type PageState = "ready" | "login" | "other"

const PROFILE = join(homedir(), ".aicraft", "webwright", "chrome-profile")
/** 脚本自己那个 Chrome 的固定端口；用户手开的浏览器多半在这几个里。 */
const PORT = 9333
const PORTS = [9333, 9222, 9223, 9224]
const START_TIMEOUT_MS = 20_000

function chromePath() {
  const candidates =
    platform() === "darwin"
      ? ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"]
      : platform() === "win32"
        ? [join(process.env.PROGRAMFILES ?? "C:\\Program Files", "Google", "Chrome", "Application", "chrome.exe")]
        : ["/usr/bin/google-chrome", "/usr/bin/google-chrome-stable", "/opt/google/chrome/chrome"]
  return candidates.find((path) => existsSync(path))
}

async function probe(port: number) {
  const response = await fetch(`http://127.0.0.1:${port}/json/version`, {
    signal: AbortSignal.timeout(500),
  }).catch(() => undefined)
  if (!response?.ok) return false
  const body = (await response.json().catch(() => undefined)) as Record<string, unknown> | undefined
  // Electron 客户端也开 CDP，但它不是浏览器，不接管。
  return typeof body?.webSocketDebuggerUrl === "string" && !String(body["User-Agent"]).includes("Electron/")
}

/**
 * 用户日常那个 Chrome 没开调试端口，webwright 就不会另起一个（它怕在别人背后弹窗）。
 * 脚本要无人值守，所以自己把带调试端口的那个 Chrome 拉起来：独立 profile，不碰用户正在用的窗口。
 */
async function ensureBrowser(emit: (event: Event) => void): Promise<string | undefined> {
  for (const port of PORTS) {
    if (await probe(port)) return `http://127.0.0.1:${port}`
  }
  const chrome = chromePath()
  if (chrome === undefined) {
    emit({ t: "needs_human", id: "page", code: "PAGE_UNAVAILABLE", detail: { chrome: "not installed" } })
    return undefined
  }
  // 端口写死：上一次跑起来的那个 Chrome 还活着时，这一句就能直接接管，不用再起一个。
  // 端口交给 Chrome 自己挑的话，下一次运行就再也找不回它在哪个端口上了。
  const child = spawn(
    chrome,
    [`--user-data-dir=${PROFILE}`, `--remote-debugging-port=${PORT}`, "--no-first-run", "--no-default-browser-check"],
    { detached: true, stdio: "ignore" },
  )
  child.unref()
  const deadline = Date.now() + START_TIMEOUT_MS
  // 这里等的是「外部进程把端口打开」这件事：页面还不存在，没有 DOM 可观察，只能按小间隔探端口。
  while (Date.now() < deadline) {
    if (await probe(PORT)) return `http://127.0.0.1:${PORT}`
    await new Promise((resolve) => setTimeout(resolve, 200))
  }
  emit({
    t: "needs_human",
    id: "page",
    code: "PAGE_UNAVAILABLE",
    detail: { chrome: "did not expose CDP", port: PORT, profile: PROFILE },
  })
  return undefined
}

/** 页面自己找、自己开、自己等。浏览器被关掉、OA 掉登录、页面没渲染，都在这里判。 */
async function ensurePage(
  template: Record<string, any>,
  profile: Record<string, any>,
  drive: Drive,
  emit: (event: Event) => void,
): Promise<number | undefined> {
  const prefix = String(template.target.urlPrefix)
  const createUrl = String(template.source.createUrl)
  const fail = (code: Code, detail: unknown) => {
    emit({ t: "needs_human", id: "page", code, detail })
    return undefined
  }

  // 浏览器没开、或者连不上调试端口，webwright 自己会去找、去起；连它也失败才算错。
  const listed = await drive.tabs().catch(() => undefined)
  if (listed === undefined) return fail("PAGE_UNAVAILABLE", { browser: "unreachable" })

  // 已经有 ITSM 标签页且会话还在，就直接接着用。标签页被关掉不代表会话过期：
  // 没有标签页也先直接开一次 ITSM，能落到表单就不用再去碰 OA。
  const existing = listed.tabs.find((tab) => tab.url.startsWith(prefix))
  const reuse =
    existing === undefined ? await openItsm(drive, template) : await landOnForm(drive, existing.id, createUrl)
  if (reuse !== undefined) emit({ t: "run.enter", via: "reuse" })
  const tab = reuse ?? (await enterFromOa(drive, template, profile, emit))
  if (tab === undefined) return undefined

  // 创建页没提交就可丢弃：上一次运行留下的资源和草稿一并清掉，重新来。
  const stale = await page<{ count: number }>(
    drive,
    tab,
    `
    const area = document.querySelector('.com-TABLE_FORM');
    const count = area ? Number((area.innerText.match(/共\\s*(\\d+)\\s*条/) || [])[1] ?? 0) : 0;
    return { count };
  `,
  ).catch(() => ({ count: 0 }))
  if (stale.count > 0) {
    if (String(template.guard?.onExisting ?? "reset") === "stop")
      return fail("LOCATOR_MISMATCH", { existing: stale.count })
    emit({ t: "run.reset", reason: "resources", count: stale.count })
    await drive.navigate(tab, createUrl).catch(() => undefined)
    const again = await state(drive, tab, 20000)
    if (again !== "ready") return fail("PAGE_UNAVAILABLE", { state: again })
  }
  return tab
}

type OaState = "home" | "login" | "other"

type Ref = { ref: string; role: string; name: string; extra: string }

/** snapshot 的每一行就是 `[e12] role "名字" 其余属性`，按角色和名字就够定位了。 */
function refsOf(content: string): Ref[] {
  return content.split("\n").flatMap((line) => {
    const match = /^\[(e\d+)\] (\w+)(?: "(.*?)")?(.*)$/u.exec(line)
    if (match === null) return []
    return [{ ref: match[1]!, role: match[2]!, name: match[3] ?? "", extra: match[4]! }]
  })
}

/**
 * OA 的登录态只活在那个标签页的内存里：另开一个标签页就是未登录。
 * 所以登录和「点 IT服务 跳 ITSM」必须在同一个标签页里完成。
 */
/**
 * 拿到一张用于 ITSM 的票据：拿 OA 的 JWT 去 singleLoginServlet 换，返回一段自动提交的表单。
 * 这条路不碰页面，登录态在 localStorage 里就够。
 */
async function ticketFromOa(drive: Drive, tabID: number, token: string, service: string, itsm: string) {
  const authUrl = `${itsm}/douc_support/sso/proxy/authenticationUrl`
  const asked = await page<{ ticket: string | null }>(
    drive,
    tabID,
    `
    // servlet 和 OA 同源，直接走相对路径。
    const res = await fetch('/api1/singleLoginServlet', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        op: 'getLoginData',
        token: ${JSON.stringify(token)},
        root: { sys: 'itsmnew', url: ${JSON.stringify(authUrl)} + '?service=' + encodeURIComponent(${JSON.stringify(service)}) },
      }),
    });
    const html = await res.text();
    return { ticket: (html.match(/value='([^']+)'/) ?? [])[1] ?? null };
  `,
  ).catch(() => undefined)
  return asked?.ticket ?? undefined
}

/**
 * 把票据换成 ITSM 会话。响应不是直接落地，而是一串 302 经过 proxy.html 中转，
 * 所以必须让浏览器真的提交表单并等它跳完，用 fetch 跟不过去。
 */
async function authenticate(drive: Drive, tabID: number, ticket: string) {
  // 表单一提交，当前文档就被销毁，evaluate 的回包很可能直接抛错；这不是失败，别拿它当判据。
  await page<boolean>(
    drive,
    tabID,
    `
    const form = document.createElement('form');
    form.method = 'POST';
    form.action = location.origin + '/docp/douc_support/sso/proxy/authentication';
    const input = document.createElement('input');
    input.type = 'hidden';
    input.name = 'token';
    input.value = ${JSON.stringify(ticket)};
    form.appendChild(input);
    document.body.appendChild(form);
    form.submit();
    return true;
  `,
  ).catch(() => undefined)
  return (await waitApp(drive, tabID, 20000)) !== undefined
}

/** 跳转是浏览器自己走的，页面里没有可观察的 DOM；只能在标签页列表上等它落到应用路由。 */
async function waitApp(drive: Drive, tabID: number, limit: number) {
  const deadline = Date.now() + limit
  while (Date.now() < deadline) {
    const hit = (await drive.tabs()).tabs.find((tab) => tab.id === tabID && /\/docp\/#\//u.test(tab.url))
    if (hit !== undefined) return hit.url
    await new Promise((resolve) => setTimeout(resolve, 300))
  }
  return undefined
}

/**
 * OA 的 JWT 不是页面一打开就有的：应用会用会话 cookie 在后台换一次，几秒后才写进 localStorage。
 * 这里等一会儿再判，否则会把一个刚恢复的登录态当成未登录，白跑一遍验证码。
 */
async function oaToken(drive: Drive, tabID: number, wait = 0) {
  const deadline = Date.now() + wait
  for (;;) {
    const token = await page<{ token: string | null }>(drive, tabID, "return { token: localStorage.getItem('xm-accessToken') };")
      .then((value) => value.token)
      .catch(() => null)
    if (token) return token
    if (Date.now() >= deadline) return undefined
    await new Promise((resolve) => setTimeout(resolve, 300))
  }
}

function itsmOrigin(template: Record<string, any>) {
  return new URL(String(template.target.urlPrefix)).origin
}

/** OA 那一侧：优先读已有的 JWT，读不到才真的登一次页面。 */
async function oaSession(
  drive: Drive,
  oaUrl: string,
  profile: Record<string, any>,
  emit: (event: Event) => void,
): Promise<number | undefined> {
  const host = new URL(oaUrl).host
  const live = (await drive.tabs()).tabs.find((tab) => tab.url.includes(host))
  let tab: number
  if (live !== undefined) {
    tab = live.id
  } else {
    const opened = await drive.open({ url: oaUrl }).catch(() => undefined)
    if (opened === undefined) {
      emit({ t: "needs_human", id: "enter", code: "PAGE_UNAVAILABLE", detail: { open: oaUrl } })
      return undefined
    }
    tab = opened.id
  }

  if ((await oaToken(drive, tab, 6000)) !== undefined) return tab
  const phase = await oaPhase(drive, tab, 20000)
  if (phase === "other") {
    emit({ t: "needs_human", id: "enter", code: "PAGE_UNAVAILABLE", detail: { oa: phase } })
    return undefined
  }
  if (phase === "login" && !(await oaLogin(drive, tab, profile, emit))) return undefined
  return tab
}

/** 页面路径只做兜底：工作台上的「IT服务」会带着 OA 会话开出一个已登录的 ITSM 标签页。 */
async function clickItsm(
  drive: Drive,
  template: Record<string, any>,
  oa: number,
  emit: (event: Event) => void,
): Promise<number | undefined> {
  if ((await oaPhase(drive, oa, 20000)) !== "home") {
    emit({ t: "needs_human", id: "enter", code: "NEED_LOGIN", detail: { oa: "workbench" } })
    return undefined
  }
  const seen = new Set((await drive.tabs()).tabs.map((tab) => tab.id))
  if (!(await clickText(drive, oa, "IT服务"))) {
    emit({ t: "needs_human", id: "enter", code: "LOCATOR_MISMATCH", detail: { entry: "IT服务" } })
    return undefined
  }
  const itsm = await waitTab(drive, seen, String(template.target.urlPrefix), 20000)
  if (itsm === undefined) {
    emit({ t: "needs_human", id: "enter", code: "PAGE_UNAVAILABLE", detail: { entry: "IT服务", why: "no-tab" } })
    return undefined
  }
  return itsm
}

/** ITSM 会话可能还在，只是标签页被关了：直接开一次，落不到表单再回 OA 换票。 */
async function openItsm(drive: Drive, template: Record<string, any>) {
  const opened = await drive.open({ url: `${itsmOrigin(template)}/docp/` }).catch(() => undefined)
  if (opened === undefined) return undefined
  return landOnForm(drive, opened.id, String(template.source.createUrl))
}

/**
 * 必须真的拉到创建页再判：标签页停在上一次的旧文档上时状态照样是 ready，
 * 但服务端会话可能已经过期，只有重新加载才看得出来。
 */
async function landOnForm(drive: Drive, tabID: number, createUrl: string) {
  await drive.navigate(tabID, createUrl).catch(() => undefined)
  return (await state(drive, tabID, 20000)) === "ready" ? tabID : undefined
}

async function enterFromOa(
  drive: Drive,
  template: Record<string, any>,
  profile: Record<string, any>,
  emit: (event: Event) => void,
): Promise<number | undefined> {
  const oaUrl = String(template.source.oaUrl)
  const createUrl = String(template.source.createUrl)
  const prefix = String(template.target.urlPrefix)

  const oa = await oaSession(drive, oaUrl, profile, emit)
  if (oa === undefined) return undefined

  // 换票优先：不点页面、不开新标签、不要验证码，看起来就像直接打开了表单页。
  const ticketOf = async (token: string | undefined) =>
    token === undefined ? undefined : ticketFromOa(drive, oa, token, createUrl, itsmOrigin(template))
  let ticket = await ticketOf(await oaToken(drive, oa))
  // 页面上残留的 JWT 有效期可能还没到，但服务端会话已经失效：换不出票就说明它是死的，
  // 必须真的登一次，不能因为「看到了 token」就当已登录。
  if (ticket === undefined) {
    if ((await oaPhase(drive, oa, 5000)) !== "login") {
      // 停在首页时先把登录页拉出来，否则登录表单根本找不到。
      await drive.navigate(oa, `${oaUrl}#/sd-login?redirect=%2F`).catch(() => undefined)
      await oaPhase(drive, oa, 15000)
    }
    if (!(await oaLogin(drive, oa, profile, emit))) return undefined
    ticket = await ticketOf(await oaToken(drive, oa, 15000))
  }
  if (ticket !== undefined) {
    const liveTab = (await drive.tabs()).tabs.find((item) => item.url.startsWith(prefix))?.id
    const tab = liveTab ?? (await drive.open({ url: `${itsmOrigin(template)}/docp/` }).catch(() => undefined))?.id
    if (tab !== undefined && (await authenticate(drive, tab, ticket))) {
      const landed = await landOnForm(drive, tab, createUrl)
      if (landed !== undefined) {
        emit({ t: "run.enter", via: "sso" })
        return landed
      }
    }
  }

  const itsm = await clickItsm(drive, template, oa, emit)
  if (itsm === undefined) return undefined
  const landed = await landOnForm(drive, itsm, createUrl)
  if (landed !== undefined) {
    emit({ t: "run.enter", via: "page" })
    return landed
  }
  emit({ t: "needs_human", id: "enter", code: "NEED_LOGIN", detail: { url: oaUrl, why: "itsm-sso" } })
  return undefined
}

async function oaLogin(
  drive: Drive,
  tabID: number,
  profile: Record<string, any>,
  emit: (event: Event) => void,
) {
  const login = (profile.login ?? {}) as { account?: string; password?: string; keychain?: string }
  const account = login.account
  if (account === undefined) {
    emit({ t: "needs_human", id: "login", code: "FIELD_AMBIGUOUS", detail: { field: "profile.login.account" } })
    return false
  }
  const password = login.password ?? readPassword(login.keychain ?? "changhong-oa")
  if (password === undefined) {
    emit({
      t: "needs_human",
      id: "login",
      code: "NEED_LOGIN",
      detail: {
        account,
        why: "password",
        hint: `security add-generic-password -a ${account} -s ${login.keychain ?? "changhong-oa"} -w`,
      },
    })
    return false
  }

  const db = join(homedir(), "Documents", "CHFile", `cs${account}`, "chatmsg.db")

  const form = refsOf((await drive.snapshot(tabID, 3000)).content)
  const accountRef = form.find((item) => item.role === "input" && item.extra.includes("type=text"))?.ref
  const passwordRef = form.find((item) => item.role === "input" && item.extra.includes("type=password"))?.ref
  if (accountRef === undefined || passwordRef === undefined) {
    emit({ t: "needs_human", id: "login", code: "LOCATOR_MISMATCH", detail: { field: "登录表单" } })
    return false
  }
  // 这两个框必须走真实输入：合成 input 事件在这个页面上改不动它的表单状态，提交时会说"请先输入账号"。
  await drive.fill(tabID, accountRef, account).catch(() => undefined)
  await drive.fill(tabID, passwordRef, password).catch(() => undefined)

  // 验证码是按风控给的：认过的设备上这一格是藏着的，藏着的就别去要。
  if ((await codeVisible(drive, tabID)) && !(await solveCode(drive, tabID, db, account, emit))) return false

  if (!(await clickText(drive, tabID, "登录"))) {
    emit({ t: "needs_human", id: "login", code: "LOCATOR_MISMATCH", detail: { field: "登录" } })
    return false
  }

  // 也有设备是点了登录之后才把验证码这一格亮出来，所以结果要看提交之后。
  const outcome = await loginOutcome(drive, tabID, 20000)
  if (outcome === "home") return true
  if (outcome === "code") {
    if (!(await solveCode(drive, tabID, db, account, emit))) return false
    if (!(await clickText(drive, tabID, "登录"))) {
      emit({ t: "needs_human", id: "login", code: "LOCATOR_MISMATCH", detail: { field: "登录" } })
      return false
    }
    if (await waitHome(drive, tabID, 25000)) return true
  }
  emit({ t: "needs_human", id: "login", code: "NEED_LOGIN", detail: { why: "rejected", phase: outcome } })
  return false
}

/** 验证码这一格要真的露出来才算数：它一直在 DOM 里，只是被风控藏着。 */
function codeVisible(drive: Drive, tabID: number) {
  return page<boolean>(
    drive,
    tabID,
    `return Array.from(document.querySelectorAll('input')).some((i) => (i.placeholder ?? '').includes('虹云通验证码') && i.offsetParent !== null);`,
  ).catch(() => false)
}

/** 提交之后等结果：进工作台，或者页面把验证码亮出来。 */
async function loginOutcome(drive: Drive, tabID: number, limit: number): Promise<"home" | "code" | "other"> {
  const deadline = Date.now() + limit
  for (;;) {
    const remaining = deadline - Date.now()
    if (remaining <= 0) return "other"
    const hit = await page<"home" | "code" | null>(
      drive,
      tabID,
      `
      const hit = await waitFor(() => {
        if (/#\\/sd-frame/u.test(location.href)) return 'home';
        const input = Array.from(document.querySelectorAll('input')).find((i) => (i.placeholder ?? '').includes('虹云通验证码'));
        if (input && input.offsetParent !== null) return 'code';
        return undefined;
      }, ${Math.min(3000, remaining)});
      return hit ?? null;
    `,
    ).catch(() => null)
    if (hit !== null) return hit
  }
}

/** 要一次验证码并填进那一格；拿不到就停下等人。 */
async function solveCode(
  drive: Drive,
  tabID: number,
  db: string,
  account: string,
  emit: (event: Event) => void,
) {
  const before = latestCodeId(db)
  const spot = await page<{ x: number; y: number } | null>(
    drive,
    tabID,
    `
    const el = Array.from(document.querySelectorAll('span, div, a, button'))
      .filter((e) => e.innerText.trim() === '获取虹云通验证码' && e.offsetParent !== null && e.getBoundingClientRect().width > 0)
      .pop();
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    return { x: Math.round(rect.x + rect.width / 2), y: Math.round(rect.y + rect.height / 2) };
  `,
  )
  if (spot === null) {
    emit({ t: "needs_human", id: "login", code: "LOCATOR_MISMATCH", detail: { field: "获取虹云通验证码" } })
    return false
  }
  // 这一下要真的点：合成事件在 OA 上不生效。
  await drive.clickAt(tabID, spot.x, spot.y, {})

  const code = await waitCode(db, before, 60_000)
  if (code === undefined) {
    emit({
      t: "needs_human",
      id: "login",
      code: "NEED_LOGIN",
      detail: { why: "code", hint: "虹云通没收到新验证码（页面可能还在重发倒计时里）" },
    })
    return false
  }

  const after = refsOf((await drive.snapshot(tabID, 3000)).content)
  // 验证码框是账号之外那个 type=text：snapshot 里 input 的名字是框里的值，认不出来。
  const codeRef = after
    .filter((item) => item.role === "input" && item.extra.includes("type=text") && item.name !== account)
    .map((item) => item.ref)
    .pop()
  if (codeRef === undefined) {
    emit({ t: "needs_human", id: "login", code: "LOCATOR_MISMATCH", detail: { field: "验证码" } })
    return false
  }
  await drive.fill(tabID, codeRef, code).catch(() => undefined)
  return true
}

/** 等 OA 从登录页落到工作台：跳转会换文档，观察要分段重来。 */
async function waitHome(drive: Drive, tabID: number, limit: number) {
  const deadline = Date.now() + limit
  for (;;) {
    const remaining = deadline - Date.now()
    if (remaining <= 0) return false
    const hit = await page<boolean>(
      drive,
      tabID,
      `
      const ok = await waitFor(() => (/#\\/sd-frame/u.test(location.href) ? true : undefined), ${Math.min(3000, remaining)});
      return ok === true;
    `,
    ).catch(() => false)
    if (hit) return true
  }
}

/** 登录页和登录后的工作台都靠 hash 路由区分，登录页没有 .dosm-form-item，不能复用 ITSM 那套判断。 */
async function oaPhase(drive: Drive, tabID: number, limit = 20000): Promise<OaState> {
  const deadline = Date.now() + limit
  for (;;) {
    const remaining = deadline - Date.now()
    if (remaining <= 0) return "other"
    const result = await page<{ state: OaState }>(
      drive,
      tabID,
      `
    const hit = await waitFor(() => {
      if (/#\\/sd-frame/u.test(location.href)) return 'home';
      // 登录页的账号框文案不固定，但密码框一定在；只看 placeholder 会漏判成 other。
      if (document.querySelector('input[type=password]')) return 'login';
      if (Array.from(document.querySelectorAll('input')).some((item) => item.placeholder === '请输入您的账号')) return 'login';
      if (/#\\/sd-login/u.test(location.href)) return 'login';
      return undefined;
    }, ${Math.min(3000, remaining)});
    return { state: hit ?? 'other' };
  `,
    ).catch(() => ({ state: "other" as OaState }))
    if (result.state !== "other") return result.state
  }
}

/** OA 的按钮和输入框都认真实点击/输入，合成事件在那边不生效，所以走 ref。 */
function clickText(drive: Drive, tabID: number, text: string) {
  return drive.snapshot(tabID, 3000).then((snap) => {
    const item = refsOf(snap.content).find((entry) => entry.name === text)
    if (item === undefined) return false
    return drive
      .click(tabID, item.ref, {})
      .then(() => true)
      .catch(() => false)
  })
}

/** 点「IT服务」是新开标签页：等的是新页面出现这件事，只能按小间隔看标签页列表。 */
async function waitTab(drive: Drive, seen: Set<number>, prefix: string, limit: number) {
  const deadline = Date.now() + limit
  while (Date.now() < deadline) {
    const hit = (await drive.tabs()).tabs.find((tab) => !seen.has(tab.id) && tab.url.startsWith(prefix))
    if (hit !== undefined) return hit.id
    await new Promise((resolve) => setTimeout(resolve, 300))
  }
  return undefined
}

/** 密码不进模板：档案里写了就用档案，否则钥匙串，再否则环境变量。 */
function readPassword(keychain: string) {
  const env = process.env.CHANGHONG_OA_PASSWORD
  if (env !== undefined && env.length > 0) return env
  const out = spawnSync("security", ["find-generic-password", "-s", keychain, "-w"], { encoding: "utf8" })
  const value = out.status === 0 ? out.stdout.trim() : ""
  return value.length > 0 ? value : undefined
}

function queryCode(db: string, after: number) {
  try {
    const store = new Database(db, { readonly: true })
    try {
      const row = store
        .query<{ id: number; data: string }, [number]>(
          "select Id as id, UserData as data from chatmsg where Sender='biz_ch_oa' and MsgType=150 and Id > ? order by Id limit 1",
        )
        .get(after)
      if (row === undefined || row === null) return undefined
      const title = (JSON.parse(row.data) as { main_title?: string }).main_title
      const code = /验证码是(\d{6})/u.exec(String(title))?.[1]
      return code === undefined ? undefined : { id: row.id, code }
    } finally {
      store.close()
    }
  } catch {
    return undefined
  }
}

/** 当前最新一条验证码的 Id：等到比它更大的那条，才是这次新发的。 */
function latestCodeId(db: string) {
  try {
    const store = new Database(db, { readonly: true })
    try {
      const row = store
        .query<{ id: number | null }, []>(
          "select max(Id) as id from chatmsg where Sender='biz_ch_oa' and MsgType=150",
        )
        .get()
      return row?.id ?? 0
    } finally {
      store.close()
    }
  } catch {
    return 0
  }
}

/** 验证码是外部进程（虹云通）推过来的，没有 DOM 可观察，只能小间隔看本机消息库。 */
async function waitCode(db: string, after: number, limit: number) {
  const deadline = Date.now() + limit
  while (Date.now() < deadline) {
    const hit = queryCode(db, after)
    if (hit !== undefined) return hit.code
    await new Promise((resolve) => setTimeout(resolve, 700))
  }
  return undefined
}


async function state(drive: Drive, tabID: number, limit = 20000): Promise<PageState> {
  // 页面一跳转，上一份文档里的 MutationObserver 就死了、等不到任何变化，
  // 所以观察要分段做：每段等不到就重跑一次，落到新的文档上继续等。
  const deadline = Date.now() + limit
  for (;;) {
    const remaining = deadline - Date.now()
    if (remaining <= 0) return "other"
    const result = await page<{ state: PageState }>(
      drive,
      tabID,
      `
    const hit = await waitFor(() => {
      // 表单骨架出来了不代表加载完了：按钮旁还挂着「Loading...」时不能当成就绪。
      if (document.querySelectorAll('.dosm-form-item').length > 5 && !busy()) return 'ready';
      // URL 里的 sso 不能当登录页：未登录时 ITSM 先落到 sso/source 中转页，之后会自己跳回来。
      // 只有真的出现密码框或登录路由才算未登录。
      if (document.querySelector('input[type=password]')) return 'login';
      if (/#\\/sd-login|\\/(login|passport|oauth|signin)(\\/|$|\\?)/i.test(location.href)) return 'login';
      return undefined;
    }, ${Math.min(3000, remaining)});
    return { state: hit ?? 'other' };
  `,
    ).catch(() => ({ state: "other" as PageState }))
    if (result.state !== "other") return result.state
  }
}

/**
 * 按钮：找到唯一可见的同名按钮，真实点下去，再等页面真的换了状态。
 * 点完就当成功不行——校验没通过时 URL 不动，下一步会在旧页面上乱找。
 */
async function pressButton(drive: Drive, tabID: number, step: string, label: string) {
  const spot = unwrap(
    step,
    await page<{ x: number; y: number; url: string } | { err: string; detail?: unknown }>(
      drive,
      tabID,
      `
    const all = Array.from(document.querySelectorAll('button')).filter(
      (b) => b.offsetParent !== null && b.innerText.trim() === ${JSON.stringify(label)},
    );
    if (all.length === 0)
      return no('locator', {
        button: ${JSON.stringify(label)},
        buttons: Array.from(document.querySelectorAll('button')).filter((b) => b.offsetParent !== null).map((b) => b.innerText.trim()).filter(Boolean),
      });
    if (all.length > 1) return no('locator', { button: ${JSON.stringify(label)}, count: all.length });
    const button = all[0];
    button.scrollIntoView({ block: 'center' });
    const rect = button.getBoundingClientRect();
    return { x: Math.round(rect.x + rect.width / 2), y: Math.round(rect.y + rect.height / 2), url: location.href };
  `,
    ),
  )
  await drive.clickAt(tabID, spot.x, spot.y, {})

  const outcome = await page<{ url: string; modal: string[]; message: string[]; success: boolean } | undefined>(
    drive,
    tabID,
    `
    const shown = (sel) => Array.from(document.querySelectorAll(sel)).filter((x) => x.offsetParent !== null);
    const read = () => ({
      url: location.href,
      modal: shown('.ant-modal-wrap, .dosm-modal-wrap').map((x) => (x.innerText || '').replace(/\\s+/g, ' ').trim().slice(0, 240)).filter(Boolean),
      message: shown('.ant-message-notice, .dosm-message-notice, .ant-notification-notice').map((x) => (x.innerText || '').replace(/\\s+/g, ' ').trim().slice(0, 160)).filter(Boolean),
      success: /提交成功|创建成功/.test(document.body.innerText),
    });
    const hit = await waitFor(() => {
      const now = read();
      if (now.url !== ${JSON.stringify(spot.url)} || now.success || now.modal.length || now.message.length) return now;
      return undefined;
    }, 15000);
    return hit ?? { ...read(), url: location.href, success: false, timedOut: true };
  `,
  ).catch(() => undefined)

  // 导航把执行上下文销毁了，evaluate 会直接失败；这本身就是「页面换了」。
  const url = outcome?.url ?? (await drive.tabs()).tabs.find((tab) => tab.id === tabID)?.url ?? ""
  if (outcome === undefined || url !== spot.url || outcome.success) return { url, button: label }

  const detail = { ...outcome, url }
  // 「提交成功」本身是 toast，不是错误；真正失败的是别的提示。
  if (outcome.message.some((text) => /提交成功|创建成功|操作成功/.test(text))) return { url, button: label, message: outcome.message }
  if (outcome.modal.length) throw new NeedsHuman("UNKNOWN_DIALOG", step, detail)
  if (outcome.message.length) throw new NeedsHuman("SUBMIT_REJECTED", step, detail)
  throw new NeedsHuman("SUBMIT_REJECTED", step, { ...detail, timedOut: true })
}

/**
 * 待办列表里找到刚提交的那张单，打开补充信息页。
 * 同一标题的多张单不猜，直接报给用户。
 */
async function openTodo(
  drive: Drive,
  tabID: number,
  step: string,
  title: string,
  match: { status: string; node: string },
) {
  const current = (await drive.tabs()).tabs.find((tab) => tab.id === tabID)?.url ?? ""
  const listUrl = new URL("/docp/dosm/dosm/list/dosm_my_task?viewTag=MY_TODO", current).toString()
  await drive.navigate(tabID, listUrl)
  // 之前打开过的工单页还在标签栏里，导航后必须切回「我的待办」，否则读到的是详情页 DOM。
  const todoTab = unwrap(
    step,
    await page<{ x: number; y: number; selected: boolean } | { err: string; detail?: unknown }>(
      drive,
      tabID,
      `
    const tab = await waitFor(
      () => Array.from(document.querySelectorAll('[role=tab]')).find((x) => x.innerText.trim().startsWith('我的待办')),
      15000,
    );
    if (!tab) return no('locator', { tab: '我的待办' });
    const rect = tab.getBoundingClientRect();
    return { x: Math.round(rect.x + rect.width / 2), y: Math.round(rect.y + rect.height / 2), selected: tab.getAttribute('aria-selected') === 'true' };
  `,
    ),
  )
  if (!todoTab.selected) await drive.clickAt(tabID, todoTab.x, todoTab.y, {})
  const hit = unwrap(
    step,
    await page<{ x: number; y: number; bizKey: string; others: number } | { err: string; detail?: unknown }>(
      drive,
      tabID,
      `
    const rows = () => Array.from(document.querySelectorAll('tbody tr')).filter((tr) => tr.innerText.trim());
    const found = await waitFor(() => {
      const all = rows();
      if (!all.length) return undefined;
      const hits = all.filter(
        (tr) =>
          tr.innerText.includes(${JSON.stringify(title)}) &&
          tr.innerText.includes(${JSON.stringify(match.status)}) &&
          tr.innerText.includes(${JSON.stringify(match.node)}),
      );
      return hits.length ? hits : undefined;
    }, 20000);
    if (!found) return no('locator', { order: ${JSON.stringify(title)}, list: rows().length });
    // 列表按创建时间倒序，刚提交的那张一定在最前面；更早的同名单留给人工处理。
    const row = found[0];
    const span = row.querySelector('.order_name') ?? row.querySelector('span.workOrder-name');
    if (!span) return no('locator', { order: ${JSON.stringify(title)}, title: false });
    span.scrollIntoView({ block: 'center' });
    const rect = span.getBoundingClientRect();
    const bizKey = (row.innerText.match(/[A-Za-z0-9-]{10,}/) || [''])[0];
    return { x: Math.round(rect.x + Math.min(60, rect.width / 2)), y: Math.round(rect.y + rect.height / 2), bizKey, others: found.length - 1 };
  `,
    ),
  )
  await drive.clickAt(tabID, hit.x, hit.y, {})

  const opened = unwrap(
    step,
    await page<{ url: string } | { err: string; detail?: unknown }>(
      drive,
      tabID,
      `
    const hit = await waitFor(
      () => document.querySelector('.com-TABLE_FORM') && document.body.innerText.includes('申请信息')
        ? { url: location.href }
        : undefined,
      20000,
    );
    if (!hit) return no('locator', { detail: '补充信息' });
    return hit;
  `,
    ),
  )
  return { order: hit.bizKey, others: hit.others, url: opened.url }
}

/** 把审批情况表切到 100 条/页，避免只处理第一页。 */
async function pageSize(drive: Drive, tabID: number, step: string, label: string, size: number) {
  const result = await page<Record<string, unknown> | { err: string; detail?: unknown }>(
    drive,
    tabID,
    `
    const sized = await setPageSize(${JSON.stringify(label)}, ${size});
    if (sized.err) return no('locator', sized.detail);
    const it = byLabel(${JSON.stringify(label)});
    return { ...sized, total: (it?.textContent.match(/共\\s*(\\d+)\\s*条/) || [])[0] ?? null };
  `,
  )
  return unwrap(step, result)
}

function globSource(pattern: string) {
  return `^${pattern.replace(/[.+?^${}()|[\]\\]/gu, "\\$&").replace(/\*/gu, ".*")}$`
}

/**
 * 补充信息的账号列：先删掉没有可用账号的行，再一次性把选中值写进表格状态。
 * 选项来自 linkFieldContent 的缓存，不再逐个开下拉。
 */
async function accounts(
  drive: Drive,
  tabID: number,
  step: string,
  label: string,
  column: string,
  size: number,
  rule: { ignore?: string[]; prefer?: string[] },
) {
  const ignore = JSON.stringify(rule.ignore ?? ["[Empty]"])
  const prefer = JSON.stringify((rule.prefer ?? []).map(globSource))
  const result = await page<Record<string, unknown> | { err: string; detail?: unknown }>(
    drive,
    tabID,
    `
    // 页面可能被重置、控件可能消失，卡住时必须说清楚卡在哪一步，而不是把整步拖到超时。
    const trace = [];
    const t0 = Date.now();
    let frames = 0;
    const tick = () => { frames++; requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
    // 超时时必须能分清是「页面在算」还是「标签页被节流」：帧数不动就是后者。
    const probe = () => ({
      vis: document.visibilityState,
      frames,
      req: performance.getEntriesByType('resource').filter((e) => e.name.includes('linkFieldContent')).map((e) => Math.round(e.startTime) + '+' + Math.round(e.duration)).slice(-3),
    });
    const mark = (name) => trace.push(name + '@' + (Date.now() - t0));
    const deadline = () => Date.now() - t0 > 300000 ? no('locator', { timeout: true, trace: trace.slice(-10), ...probe() }) : undefined;
    // 删一行之后，行数先变，选项重算还在后面跑。第二次删除如果叠上去，两次重算
    // 会纠缠成几分钟；所以每次都等页面真正安静下来再动下一行。
    let lastActivity = Date.now();
    new MutationObserver(() => {
      lastActivity = Date.now();
    }).observe(document.documentElement, { childList: true, subtree: true, characterData: true });
    try {
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) if (entry.duration > 300) lastActivity = Date.now();
      }).observe({ entryTypes: ['longtask'] });
    } catch {
      // 不支持 longtask 的浏览器就只靠 DOM 变化判断。
    }
    const settled = () => !busy() && Date.now() - lastActivity > 1200;
    // 表格组件的 props 才是数据真身：data 是行、linkageChangeOptions 是每行算出来的选项。
    // DOM 里的下拉只是投影，翻页/删行后补位进来的行会短暂空着；按它判断「没账号」会误删好行。
    const form = () => document.querySelector('.com-TABLE_FORM');
    const totalRows = () => {
      const it = form()?.closest('.dosm-form-item');
      const match = (it?.textContent ?? '').match(/共\\s*(\\d+)\\s*条/u);
      return match ? Number(match[1]) : null;
    };
    // 表格组件是账号格子的祖先，从下拉的 fiber 往上数几层就到，不用每次从根扫整棵树。
    const tableOf = () => {
      const select = form()?.querySelector('.dosm-select');
      if (!select) return null;
      const key = Object.keys(select).find((name) => name.startsWith('__reactFiber$'));
      let fiber = key ? select[key] : null;
      for (let i = 0; i < 20 && fiber; i++) {
        const props = fiber.memoizedProps;
        if (props && Array.isArray(props.data) && Array.isArray(props.columns) && props.linkageChangeOptions) return props;
        fiber = fiber.return;
      }
      return null;
    };
    const ignored = new Set(${ignore});
    const prefer = ${prefer}.map((source) => new RegExp(source, 'iu'));
    // null 表示这一行还没算出来，不能当成「没有账号」。
    const candidatesAt = (props, row) => {
      const entry = props.linkageChangeOptions[String(row)];
      const list = entry && entry[${JSON.stringify(column)}];
      return Array.isArray(list) ? list.filter((o) => o.label && !ignored.has(o.label)) : null;
    };
    // 整表算完 = 行号和选项一一对齐，且每行都有数组。
    const computed = () => {
      const props = tableOf();
      if (!props) return undefined;
      if (Object.keys(props.linkageChangeOptions ?? {}).length !== props.data.length) return undefined;
      const lists = props.data.map((_, row) => candidatesAt(props, row));
      return lists.every(Array.isArray) ? { props, lists } : undefined;
    };
    const domRows = () =>
      Array.from(form()?.querySelectorAll('.dosm-select') ?? []).flatMap((select) => {
        const key = Object.keys(select).find((name) => name.startsWith('__reactFiber$'));
        if (!key) return [];
        let fiber = select[key];
        let cell = null;
        for (let i = 0; i < 20 && fiber; i++) {
          const props = fiber.memoizedProps;
          if (!cell && props && props.fieldCode === ${JSON.stringify(column)} && typeof props.onChange === 'function') cell = props;
          fiber = fiber.return;
        }
        if (!cell) return [];
        let row = select;
        for (let i = 0; i < 12 && row.parentElement; i++) {
          row = row.parentElement;
          if (row.children.length >= 10) break;
        }
        return [{
          cell,
          row,
          resource: (row.children[5]?.textContent ?? '').trim(),
          ip: (row.children[8]?.textContent ?? '').trim(),
          text: select.textContent.trim(),
        }];
      });
    const moveTo = async (want, pageSize) => {
      const pager = pagerOf(${JSON.stringify(label)});
      if (!pager) return false;
      pager.props.onChange(want, pageSize);
      const moved = await waitFor(() => {
        const now = pagerOf(${JSON.stringify(label)});
        return now && Number(now.props.current) === want ? true : undefined;
      }, 15000);
      return moved === true;
    };

    const sized = await setPageSize(${JSON.stringify(label)}, ${size});
    if (sized.err) return no('locator', { ...sized.detail, trace });
    mark('sized:' + sized.size + ':dom' + domRows().length);
    const total = totalRows();
    if (total === null) return no('locator', { total: '共N条', trace });
    if (!(await waitFor(computed, 30000)))
      return no('option', { computed: false, rows: tableOf()?.data.length ?? 0, total, trace });
    mark('computed:' + (tableOf()?.data.length ?? -1));
    // 数据到了不等于页面到了：抽屉打开后还在继续拉行、算联动选项，这时候点删除
    // 会打在还没建好的行上，把整表重算搅成死循环。必须等页面真正安静下来。
    const calmStart = await waitFor(() => (settled() ? true : undefined), 60000);
    mark('ready:' + (calmStart ? 'y' : 'n'));

    // 先删掉没有可用账号的行。每删一行整表都会重算选项，必须等它算完、
    // 并且剩下的行和选项与「删之前去掉这一行」完全一致，才能判断下一行。
    const deleted = [];
    for (let guard = 0; guard < total; guard++) {
      const over = deadline();
      if (over) return over;
      const state = await waitFor(computed, 20000);
      if (!state) return no('option', { computed: false, deleted, trace });
      const bad = state.lists.findIndex((list) => list.length === 0);
      if (bad < 0) break;
      const row = state.props.data[bad];
      const key = row.asset_name + '|' + row.ip;
      const pager = pagerOf(${JSON.stringify(label)});
      if (!pager) return no('locator', { pager: ${JSON.stringify(label)} });
      const pageSize = Number(pager.props.pageSize) || ${size};
      const current = Number(pager.props.current) || 1;
      const want = Math.floor(bad / pageSize) + 1;
      if (want !== current) {
        mark('page:' + current + '->' + want + '/' + pageSize);
        if (!(await moveTo(want, pageSize))) return no('locator', { page: want, trace });
        continue;
      }
      // 行的 IP 格里可能是链接，文本对不上；当前页第 n 行就是 data 第 n 行，按位置认、用资源名核对。
      const start = (current - 1) * pageSize;
      const dom = domRows();
      const name = String(row.asset_name).trim();
      const target = dom[bad - start]?.resource === name ? dom[bad - start] : dom.find((r) => r.resource === name);
      if (!target) return no('locator', { row: key, dom: dom.map((r) => r.resource).slice(0, 5) });
      const icon = target.row.lastElementChild.querySelector('.anticon');
      if (!icon) return no('locator', { deleteIcon: false, row: key });
      // 单次 click 就够；补全指针序列会被表格当成拖拽，删完一次要算几分钟。
      icon.click();
      const pop = await waitFor(
        () => Array.from(document.querySelectorAll('.ant-popover, .dosm-popover')).find((x) => x.offsetParent !== null && x.textContent.includes('是否确认删除该行')),
        5000,
      );
      if (!pop) return no('locator', { popover: false, row: key });
      const confirm = Array.from(pop.querySelectorAll('button')).find((b) => b.textContent.trim() === '确认');
      if (!confirm) return no('locator', { confirm: false, row: key });
      mark('confirm:' + key + ':' + state.props.data.length);
      confirm.click();
      mark('clicked');
      // 删完这张表会重算一遍选项（服务端算，能卡十几秒）。表内行数少一行、
      // 行号和选项重新对齐，才算重算完成；选项内容本身会变，不能拿来当判据。
      const after = await waitFor(() => {
        const now = computed();
        return now && now.props.data.length === state.props.data.length - 1 ? now : undefined;
      }, 60000);
      if (!after) return no('locator', { deleteStuck: key, rows: tableOf()?.data.length ?? 0, trace, ...probe() });
      mark('deleted:' + key);
      const calm = await waitFor(() => (settled() ? true : undefined), 120000);
      mark('settled:' + (calm ? 'y' : 'n'));
      deleted.push(key);
    }

    // 逐格 onChange 每写一行都会触发一次整表重算（实测 3~5 秒），50 行就是几分钟；
    // 50 次连续压进去还会把页面拖死。表格字段的受控值是 {rowData} 数组，
    // 整表替换后只提交一次，50 行约 5 秒。
    const holderOf = () => {
      const select = form()?.querySelector('.dosm-select');
      if (!select) return null;
      const key = Object.keys(select).find((name) => name.startsWith('__reactFiber$'));
      let fiber = key ? select[key] : null;
      for (let i = 0; i < 30 && fiber; i++) {
        const props = fiber.memoizedProps;
        if (props && Array.isArray(props.value) && props.value[0] && props.value[0].rowData && typeof props.onChange === 'function') return props;
        fiber = fiber.return;
      }
      return null;
    };

    const state = await waitFor(computed, 20000);
    if (!state) return no('option', { computed: false, trace });
    const empty = state.lists.findIndex((list) => list.length === 0);
    if (empty >= 0) return no('option', { total, empty: state.props.data[empty].asset_name });
    // 删过行之后 fiber 可能还是旧的：写回的行数必须和当前表格一致，
    // 否则会把已经删掉的行又带回去，表格状态和表单值互相打架。
    const holder = await waitFor(() => {
      const props = tableOf();
      const now = holderOf();
      return now && props && now.value.length === props.data.length ? now : undefined;
    }, 30000);
    if (!holder) return no('locator', { holder: 'stale', holderRows: holderOf()?.value.length ?? -1, rows: tableOf()?.data.length ?? -1, trace });

    const picks = [];
    let changed = 0;
    const next = holder.value.map((row, i) => {
      const list = state.lists[i];
      if (!list || !list.length) return row;
      const pick = list.find((o) => prefer.some((re) => re.test(o.label))) ?? list[0];
      picks.push({ resource: String(row.rowData.asset_name ?? ''), label: pick.label });
      if (row.rowData.Account_number === pick.value && row.rowData.Account_number_value === pick.label) return row;
      changed++;
      return { ...row, rowData: { ...row.rowData, Account_number: pick.value, Account_number_value: pick.label } };
    });

    mark('write:' + changed);
    holder.onChange(next);
    mark('written');
    // 写没写进去不能只靠调用成功：等表格数据里的账号数与预期一致。
    const filled = picks.length;
    const verified = await waitFor(() => {
      const now = tableOf();
      if (!now) return undefined;
      const done = now.data.filter((row) => row.Account_number !== undefined && row.Account_number !== null && row.Account_number !== '').length;
      return done === filled ? true : undefined;
    }, 60000);
    if (!verified) return no('option', { expected: filled, got: tableOf()?.data.filter((row) => row.Account_number).length ?? -1, trace });
    const calm = await waitFor(() => (settled() ? true : undefined), 120000);
    mark('settled:' + (calm ? 'y' : 'n'));

    mark('done');
    return { total, filled, deleted, picks: picks.slice(0, 5), trace };

`,
  )
  return unwrap(step, result)
}

async function execute(drive: Drive, tabID: number, id: string, step: Record<string, any>, scope: Scope) {
  const value = resolve(step.value, scope)
  const anchor = (step.anchor ?? {}) as Record<string, string>

  switch (step.control ?? anchor.control) {
    case "input":
      return fill(drive, tabID, id, anchor.label!, String(value))
    case "radio":
      return choose(drive, tabID, id, anchor.label!, String(value), "radio")
    case "checkbox":
      return checkAll(drive, tabID, id, anchor.label!, value as string[])
    case "richText":
      return type(drive, tabID, id, anchor.label!, String(value))
    case "treeSelect":
      return treeSelect(drive, tabID, id, {
        label: anchor.label!,
        expand: String(step.expand?.text ?? ""),
        pick: String(value),
      })
    case "tableForm":
      return relate(drive, tabID, id, {
        label: anchor.label!,
        open: String(step.open?.text ?? "关联数据"),
        conditions: (value as Record<string, any>).match as Condition[],
        matchLogic: String((value as Record<string, any>).matchLogic ?? "or"),
        confirmText: String(step.confirm?.text ?? "确定"),
        modalTitle: String(step.modalTitle ?? "堡垒机资源"),
      })
    case "button":
      return pressButton(drive, tabID, id, anchor.label!)
    case "openTodo":
      return openTodo(drive, tabID, id, String(value), {
        status: String(step.match?.status ?? "处理中"),
        node: String(step.match?.node ?? "补充信息"),
      })
    case "pageSize":
      return pageSize(drive, tabID, id, anchor.label!, Number(value))
    case "accountTable":
      return accounts(
        drive,
        tabID,
        id,
        anchor.label!,
        String(step.column ?? "Account_number"),
        Number(step.pageSize ?? 100),
        (value as { ignore?: string[]; prefer?: string[] }) ?? {},
      )
    default:
      throw new NeedsHuman("LOCATOR_MISMATCH", id, { control: step.control ?? anchor.control })
  }
}
