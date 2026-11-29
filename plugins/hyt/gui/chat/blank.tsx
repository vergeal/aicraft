/** @jsxImportSource react */
import type { Context } from "@aicraft/aix/gui"
import type { Phase } from "./contract.js"
import { text } from "./i18n.js"

/**
 * 整页状态：加载、空态、错误。
 *
 * 三种都是同一套「左侧一道封红 + 标题 + 说明 + 动作」的排法，加载态额外画成三栏骨架，
 * 避免整页转圈把布局先撑起来又塌回去。阶段变化要能原地切换，所以用 Show 分支而不是提前 return。
 */
export function Blank(props: {
  ctx: Context
  phase: Phase
  detail: string
  /** 后台静默登录的失败原因；空串时不显示。 */
  authError: string
  /** 凭据来源：决定动作区显示「登录」还是「退出登录」。 */
  credential: "saved" | "client" | "missing"
  onRetry: () => void
  onSettings: () => void
  /** 打开登录页，用账号密码登录。 */
  onLogin: () => void
  /** 重新登录入口：已保存凭据不可用（例如被服务器强制下线）时清掉凭据回到登录页。 */
  onLogout?: () => void
}) {
  const title = () => {
    if (props.phase === "no-account") return text(props.ctx, "hyt.chat.state.title.no-account")
    if (props.phase === "no-data") return text(props.ctx, "hyt.chat.state.title.no-data")
    if (props.phase === "error") return text(props.ctx, "hyt.chat.state.title.error")
    return text(props.ctx, "hyt.chat.state.title.empty")
  }
  const body = () => {
    if (props.phase === "no-account") return text(props.ctx, "hyt.chat.state.body.no-account")
    if (props.phase === "no-data") return text(props.ctx, "hyt.chat.state.body.no-data")
    if (props.phase === "error") return text(props.ctx, "hyt.chat.state.body.error")
    return text(props.ctx, "hyt.chat.state.body.empty")
  }
  const detail = () => props.detail
  return props.phase !== "loading" ? (
    <div className="blank">
      <div className="blank-brand">{text(props.ctx, "hyt.chat.blank.brand")}</div>
      <div className="blank-inner">
        <h2 className="blank-title">{title()}</h2>
        <p className="blank-body">{body()}</p>
        {props.authError.length > 0 && (
          <p className="login-error">
            {text(props.ctx, "hyt.chat.state.auth.failed", {
              message: props.authError,
            })}
          </p>
        )}
        <div className="blank-actions">
          {/*
              没有已保存凭据时，「登录」就是主按钮：靠客户端 login.db 里的旧账号登录失败、
              或者刚装好还没登录，都从这里直接输入账号密码，不用先去找别处。
             */}
          {props.credential !== "saved" ? (
            <>
              <button className="button" type="button" onClick={() => props.onLogin()}>
                {text(props.ctx, "hyt.chat.rail.login")}
              </button>
              <button className="ghost" type="button" onClick={() => props.onRetry()}>
                {text(props.ctx, "hyt.chat.action.detect")}
              </button>
              {props.phase !== "error" && (
                <button className="ghost" type="button" onClick={() => props.onSettings()}>
                  {text(props.ctx, "hyt.chat.action.settings")}
                </button>
              )}
            </>
          ) : (
            <>
              <button className="button" type="button" onClick={() => props.onRetry()}>
                {text(props.ctx, props.phase === "error" ? "hyt.chat.action.retry" : "hyt.chat.action.detect")}
              </button>
              <button className="ghost" type="button" onClick={() => props.onLogin()}>
                {text(props.ctx, "hyt.chat.rail.login")}
              </button>
              {/* 文件被占用的错误态只能稍后重试，打开设置解决不了问题，不给这个出口。 */}
              {props.phase !== "error" && (
                <button className="ghost" type="button" onClick={() => props.onSettings()}>
                  {text(props.ctx, "hyt.chat.action.settings")}
                </button>
              )}
              {props.onLogout !== undefined && (
                <button className="ghost" type="button" onClick={() => props.onLogout?.()}>
                  {text(props.ctx, "hyt.chat.rail.logout")}
                </button>
              )}
            </>
          )}
        </div>

        {props.phase === "error" && detail().length > 0 && (
          <details className="tech">
            <summary>{text(props.ctx, "hyt.chat.error.tech")}</summary>
            <pre>{detail()}</pre>
          </details>
        )}

        {props.phase !== "error" && detail().length > 0 && (
          <p className="panel-note">
            {text(props.ctx, "hyt.chat.state.detail")}：{detail()}
          </p>
        )}
      </div>
    </div>
  ) : (
    <div className="blank blank--frame">
      <div className="sk-rail">
        <div
          className="sk"
          style={{
            height: "14px",
            width: "55%",
            "margin-bottom": "24px",
          }}
        />
        <div className="sk w80" />
        <div className="sk w60" />
        <div className="sk w80" />
        <div className="sk w40" />
        <div className="sk w80" />
        <div className="sk w60" />
      </div>
      <div className="sk-desk">
        <div
          className="sk"
          style={{
            height: "34px",
            width: "260px",
            "margin-bottom": "28px",
          }}
        />
        <p className="sk-hint">{text(props.ctx, "hyt.chat.blank.loading")}</p>
        <div className="inner">
          <div className="sk tall w60" />
          <div className="sk w40" />
          <div
            className="sk tall w60"
            style={{
              "margin-left": "auto",
            }}
          />
          <div className="sk tall w40" />
          <div className="sk w60" />
        </div>
      </div>
    </div>
  )
}
