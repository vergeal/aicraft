/**
 * 服务端的唯一入口：读档案与模板、跑一次填报、把结果推给页面与工具。
 * 引擎必须在这里跑（bun:sqlite 读验证码、本机 Chrome），页面只读快照。
 */
import { join } from "node:path"
import { entries, ensureConfig, readYaml, writeYaml } from "./config.js"
import { run } from "./engine.js"
import { apply, create, describe, list, save, type RunRecord } from "./runs.js"
import type { Profile, Snapshot, StartInput, Template } from "./rpc.js"

export interface Service {
  snapshot(): Promise<Snapshot>
  start(input: StartInput): Promise<RunRecord>
  saveProfile(input: Profile): Promise<Snapshot>
  /** 等一次运行结束；工具用它把整次结果一次性交回模型。 */
  wait(id: string): Promise<RunRecord>
}

export function createService(input: { data: string; emit: (snapshot: Snapshot) => void }): Service {
  const pending = new Map<string, Promise<RunRecord>>()
  let history: RunRecord[] = []
  let loaded = false
  let live: RunRecord | null = null
  let catalog: { templates: Template[]; profiles: Profile[] } | null = null

  /** 运行记录只在第一次读盘，之后跟着事件走，不用每步都扫目录。 */
  async function ready() {
    if (loaded) return
    history = await list(input.data)
    loaded = true
  }

  async function catalogNow() {
    if (catalog) return catalog
    const dir = await ensureConfig(input.data)
    const [templates, profiles] = await Promise.all([entries(join(dir, "templates")), entries(join(dir, "profiles"))])
    catalog = {
      templates: templates.map((entry) => summarizeTemplate(entry.id, entry.value)),
      profiles: profiles.map((entry) => summarizeProfile(entry.id, entry.value)),
    }
    return catalog
  }

  async function snapshot(): Promise<Snapshot> {
    await ready()
    const { templates, profiles } = await catalogNow()
    return {
      time: Date.now(),
      templates,
      profiles,
      runs: structuredClone(history.slice(0, 20)),
      live: live === null ? null : structuredClone(live),
    }
  }

  async function publish() {
    input.emit(await snapshot())
  }

  async function start(payload: StartInput): Promise<RunRecord> {
    if (live !== null) throw new Error("已经有一次填报在跑，等它结束再开始。")
    const dir = await ensureConfig(input.data)
    const template = await readYaml(join(dir, "templates", `${payload.template}.yaml`))
    const profile = await readYaml(join(dir, "profiles", `${payload.profile}.yaml`))
    const keywords = payload.keywords.map((keyword) => keyword.trim()).filter((keyword) => keyword.length > 0)
    const request = {
      title: payload.title,
      resources: {
        matchLogic: typeof profile.resources?.matchLogic === "string" ? profile.resources.matchLogic : "or",
        match: keywords.map((keyword) => ({ column: "资源名称", op: "包含", keyword })),
      },
    }

    const record = create({ template: payload.template, profile: payload.profile, title: payload.title })
    live = record
    await save(input.data, record)
    await publish()

    const nameOf = labels(template)
    const done = execute(record, template, profile, request, nameOf)
    pending.set(record.id, done)
    void done.then(
      () => pending.delete(record.id),
      () => pending.delete(record.id),
    )
    return record
  }

  async function execute(
    record: RunRecord,
    template: Record<string, any>,
    profile: Record<string, any>,
    request: Record<string, any>,
    nameOf: (id: string) => string,
  ) {
    try {
      await run({
        template,
        profile,
        request,
        emit: (event) => {
          apply(record, event, nameOf)
          void publish()
        },
      })
    } catch (error) {
      record.status = "failed"
      record.error = error instanceof Error ? error.message : String(error)
    } finally {
      if (record.status === "running") {
        record.status = "failed"
        record.error ??= "运行没有正常结束"
      }
      record.finishedAt ??= new Date().toISOString()
      live = null
      history = [record, ...history]
      await save(input.data, record)
      await publish()
    }
    return record
  }

  async function saveProfile(value: Profile): Promise<Snapshot> {
    const dir = await ensureConfig(input.data)
    const path = join(dir, "profiles", `${value.id}.yaml`)
    const profile = await readYaml(path)
    profile.person = { ...profile.person, name: value.name, staffId: value.staffId, department: value.department }
    profile.login = { ...profile.login, account: value.login }
    profile.defaults = { ...profile.defaults, ...value.defaults }
    profile.resources = {
      ...profile.resources,
      matchLogic: profile.resources?.matchLogic ?? "or",
      match: value.keywords.map((keyword) => ({ column: "资源名称", op: "包含", keyword })),
    }
    profile.supplement = {
      ...profile.supplement,
      account: { ...profile.supplement?.account, ignore: value.ignore, prefer: value.prefer },
    }
    // 整份重写会丢掉原文件里的注释，所以至少留下一条说明，免得下次打开时以为文件坏了。
    await writeYaml(path, profile, [
      "这份个人档案由「ITSM 工单」页面保存，整份重写，原有的手写注释不会保留。",
      "要改档案，尽量在页面的「编辑档案」里改。",
    ])
    catalog = null
    const next = await snapshot()
    input.emit(next)
    return next
  }

  async function wait(id: string) {
    const done = pending.get(id)
    if (done) return done
    await ready()
    const finished = history.find((record) => record.id === id)
    if (finished) return finished
    throw new Error(`没有这次运行：${id}`)
  }

  return { snapshot, start, saveProfile, wait }
}

/** 模板步骤的中文名；页面与运行记录都用它，不把 id 直接给人看。 */
function labels(template: Record<string, any>) {
  const map = new Map<string, string>()
  for (const stage of (template.stages ?? []) as Array<Record<string, any>>) {
    for (const step of (stage.steps ?? []) as Array<Record<string, any>>) {
      map.set(String(step.id), String(step.name ?? step.id))
    }
  }
  return (id: string) => map.get(id) ?? id
}

function summarizeTemplate(id: string, value: Record<string, any>): Template {
  return {
    id,
    name: String(value.name ?? id),
    version: Number(value.version ?? 1),
    stages: ((value.stages ?? []) as Array<Record<string, any>>).map((stage) => ({
      id: String(stage.id ?? ""),
      name: String(stage.name ?? stage.id ?? ""),
      steps: ((stage.steps ?? []) as Array<Record<string, any>>).map((step) => ({
        id: String(step.id),
        name: String(step.name ?? step.id),
      })),
    })),
  }
}

function summarizeProfile(id: string, value: Record<string, any>): Profile {
  const person = value.person ?? {}
  const defaults = value.defaults ?? {}
  return {
    id,
    name: String(person.name ?? ""),
    staffId: String(person.staffId ?? ""),
    department: String(person.department ?? ""),
    login: String(value.login?.account ?? ""),
    defaults: {
      projectType: String(defaults.projectType ?? ""),
      downtime: String(defaults.downtime ?? ""),
      scope: String(defaults.scope ?? ""),
      businessTypes: strings(defaults.businessTypes),
      reason: String(defaults.reason ?? ""),
      supervisor: String(defaults.supervisor ?? ""),
    },
    keywords: strings(((value.resources?.match ?? []) as Array<Record<string, any>>).map((item) => item.keyword)),
    ignore: strings(value.supplement?.account?.ignore),
    prefer: strings(value.supplement?.account?.prefer),
  }
}

function strings(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : []
}

export { describe }
