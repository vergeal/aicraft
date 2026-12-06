/**
 * 运行记录：一次运行一个文件，页面和工具读同一份。
 * 事件推进入文件时不做增量，直接整份重写：一次运行最多几十个事件，几 KB 的事。
 */
import { mkdir, readdir } from "node:fs/promises"
import { join } from "node:path"
import type { Event } from "./engine.js"
import { readJson, writeJson } from "./config.js"
import type { Needs, Run, Step } from "./rpc.js"

type Mutable<T> = { -readonly [K in keyof T]: T[K] }

/** 运行记录在服务端会被逐步改写，所以这里放开 schema 的只读。 */
export type RunStep = Mutable<Step>
export type RunRecord = Mutable<Omit<Run, "needs" | "steps">> & { steps: RunStep[]; needs?: Needs }

export function create(input: { template: string; profile: string; title: string }): RunRecord {
  return {
    id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    template: input.template,
    profile: input.profile,
    title: input.title,
    status: "running",
    startedAt: new Date().toISOString(),
    steps: [],
  }
}

export async function save(data: string, record: RunRecord) {
  const dir = join(data, "runs")
  await mkdir(dir, { recursive: true })
  await writeJson(join(dir, `${record.id}.json`), record)
}

export async function list(data: string, limit = 20): Promise<RunRecord[]> {
  const dir = join(data, "runs")
  const files = await readdir(dir).catch(() => [] as string[])
  const records = await Promise.all(
    files
      .filter((name) => name.endsWith(".json"))
      .map((name) => readJson<RunRecord | undefined>(join(dir, name), undefined)),
  )
  return records
    .filter((record): record is RunRecord => record !== undefined)
    .sort((a, b) => b.startedAt.localeCompare(a.startedAt))
    .slice(0, limit)
}

/** 把引擎事件折叠进记录。未知事件直接忽略，页面只显示它认识的。 */
export function apply(record: RunRecord, event: Event, nameOf: (id: string) => string) {
  switch (event.t) {
    case "run.enter": {
      record.via = event.via
      return
    }
    case "step.start": {
      record.steps.push({ id: event.id, name: nameOf(event.id), status: "running" })
      return
    }
    case "step.done": {
      const step = lastRunning(record.steps, event.id)
      if (step) {
        step.status = "done"
        step.ms = event.ms
        step.detail = event.detail
      } else {
        record.steps.push({
          id: event.id,
          name: nameOf(event.id),
          status: "done",
          ms: event.ms,
          detail: event.detail,
        })
      }
      readOrder(record, event.id, event.detail)
      return
    }
    case "step.skip": {
      record.steps.push({ id: event.id, name: nameOf(event.id), status: "skipped" })
      return
    }
    case "needs_human": {
      const step = lastRunning(record.steps, event.id)
      if (step) step.status = "failed"
      record.status = "needs_human"
      record.needs = { step: event.id, code: event.code, message: describe(event.code, event.detail) }
      return
    }
    case "done": {
      record.status = "done"
      record.elapsed = event.elapsed
      record.finishedAt = new Date().toISOString()
      return
    }
    default:
      return
  }
}

function lastRunning(steps: RunStep[], id: string) {
  return steps.findLast((step) => step.id === id && step.status === "running")
}

/** 提交后补充信息阶段会定位到刚提交的单，单号从 openOrder 的 detail 里来。 */
function readOrder(record: RunRecord, id: string, detail: unknown) {
  if (id !== "openOrder" || typeof detail !== "object" || detail === null) return
  const order = (detail as { order?: unknown }).order
  if (typeof order === "string") record.order = order
}

/** 引擎的失败码翻译成一句人话；原始 detail 仍由事件流留着。 */
export function describe(code: string, detail: unknown) {
  const message =
    typeof detail === "object" && detail !== null && typeof (detail as { message?: unknown }).message === "string"
      ? (detail as { message: string }).message
      : ""
  switch (code) {
    case "NEED_LOGIN":
      return "OA 和 ITSM 都没有有效登录，自动登录也没有通过。请先在浏览器里登录一次 OA。"
    case "PAGE_UNAVAILABLE":
      return "浏览器没有连上，或者 Chrome 没有起来。确认本机 Chrome 能用之后重跑一次。"
    case "LOCATOR_MISMATCH":
      return `页面上找不到预期的控件${message ? `：${message}` : "。"}这通常是 ITSM 改了页面结构。`
    case "FIELD_AMBIGUOUS":
      return `同一个字段匹配到多个控件，脚本不知道该填哪个${message ? `：${message}` : "。"}`
    case "UNKNOWN_DIALOG":
      return `弹出了没见过的对话框${message ? `：${message}` : "。"}`
    case "SUBMIT_REJECTED":
      return `提交被 ITSM 拒绝了${message ? `：${message}` : "。"}`
    default:
      return message || code
  }
}
