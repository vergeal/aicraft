/**
 * 页面（GUI 主进程）与服务端共用的 RPC 契约。
 *
 * 引擎必须跑在插件服务端：它要 `bun:sqlite` 读虹云通的验证码消息，还要拉起本机 Chrome。
 * 页面只读快照、开始一次填报、保存档案，所有状态都由服务端推 `changed`。
 */
export * as Itsm from "./rpc.js"

import { Rpc } from "@aicraft/schema/rpc"
import { Schema } from "effect"

const optional = Schema.optionalKey

export const Step = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  status: Schema.Literals(["running", "done", "failed", "skipped"]),
  ms: optional(Schema.Number),
  detail: optional(Schema.Unknown),
})
export type Step = typeof Step.Type

export const Stage = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  steps: Schema.Array(Schema.Struct({ id: Schema.String, name: Schema.String })),
})
export type Stage = typeof Stage.Type

/** 一个流程模板能给页面看的部分：它分几个阶段、每个阶段有哪些步骤。 */
export const Template = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  version: Schema.Number,
  stages: Schema.Array(Stage),
})
export type Template = typeof Template.Type

/** 个人档案的扁平视图：页面按这个形状显示与保存，服务端负责还原成 YAML 的嵌套结构。 */
export const Profile = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  staffId: Schema.String,
  department: Schema.String,
  login: Schema.String,
  defaults: Schema.Struct({
    projectType: Schema.String,
    downtime: Schema.String,
    scope: Schema.String,
    businessTypes: Schema.Array(Schema.String),
    reason: Schema.String,
    supervisor: Schema.String,
  }),
  keywords: Schema.Array(Schema.String),
  ignore: Schema.Array(Schema.String),
  prefer: Schema.Array(Schema.String),
})
export type Profile = typeof Profile.Type

export const Needs = Schema.Struct({
  step: Schema.String,
  code: Schema.String,
  message: Schema.String,
})
export type Needs = typeof Needs.Type

export const Run = Schema.Struct({
  id: Schema.String,
  template: Schema.String,
  profile: Schema.String,
  title: optional(Schema.String),
  status: Schema.Literals(["running", "done", "needs_human", "failed"]),
  startedAt: Schema.String,
  finishedAt: optional(Schema.String),
  elapsed: optional(Schema.Number),
  order: optional(Schema.String),
  via: optional(Schema.String),
  steps: Schema.Array(Step),
  needs: optional(Needs),
  error: optional(Schema.String),
})
export type Run = typeof Run.Type

export const Snapshot = Schema.Struct({
  /** 每次发布都变，窗口据此刷新。 */
  time: Schema.Number,
  templates: Schema.Array(Template),
  profiles: Schema.Array(Profile),
  runs: Schema.Array(Run),
  live: Schema.NullOr(Run),
  error: optional(Schema.String),
})
export type Snapshot = typeof Snapshot.Type

export const StartInput = Schema.Struct({
  template: Schema.String,
  profile: Schema.String,
  title: Schema.String,
  keywords: Schema.Array(Schema.String),
})
export type StartInput = typeof StartInput.Type

export const Definition = Rpc.define({
  id: "changhong.itsm",
  methods: {
    snapshot: {
      input: Schema.toStandardSchemaV1(Schema.Struct({})),
      output: Schema.toStandardSchemaV1(Snapshot),
    },
    start: {
      input: Schema.toStandardSchemaV1(StartInput),
      output: Schema.toStandardSchemaV1(Run),
    },
    saveProfile: {
      input: Schema.toStandardSchemaV1(Profile),
      output: Schema.toStandardSchemaV1(Snapshot),
    },
  },
  events: {
    changed: { schema: Schema.toStandardSchemaV1(Snapshot) },
  },
})
