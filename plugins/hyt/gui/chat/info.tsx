/** @jsxImportSource react */
import type { Context } from "@aicraft/aix/gui"
import { useMemo } from "react"
import type { MemberRow, MessageRow, SessionRow } from "./contract.js"
import { text } from "./i18n.js"
import { Face, GroupFace, avatarOf } from "./avatar.js"
import { clockOf, sizeOf } from "./util.js"

/**
 * 右侧资料：会话对象、群成员、最近共享的文件。
 *
 * 只显示本机读得到的东西。部门来自通讯录，找不到就留空；不在本地库里的
 * 群设置一律指向客户端，不做假按钮。
 */
export function InfoPanel(props: {
  ctx: Context
  session: SessionRow | undefined
  directory: readonly MemberRow[]
  messages: readonly MessageRow[]
  avatars: Record<string, string>
  open: boolean
  onClose: () => void
  onOpenFile: (path: string) => void
}) {
  const members = () => props.session?.members ?? []
  const roleOf = (name: string) => {
    const hit = props.directory.find((member) => member.name === name)
    return hit?.department ?? ""
  }
  const files = useMemo(() => {
    const seen = new Set<string>()
    const out: MessageRow[] = []
    for (const message of props.messages) {
      if (message.kind !== "file" && message.kind !== "image") continue
      const name = message.fileName.length > 0 ? message.fileName : message.text
      if (name.length === 0 || seen.has(name)) continue
      seen.add(name)
      out.push(message)
      if (out.length >= 5) break
    }
    return out
  }, [])
  const meta = () => {
    const session = props.session
    if (session === undefined) return ""
    const kind = session.group
      ? text(props.ctx, "hyt.chat.sessions.group")
      : text(props.ctx, "hyt.chat.sessions.direct")
    return `${kind} · ${text(props.ctx, "hyt.chat.rail.foot")}`
  }
  return (
    <aside className="panel" role="dialog" aria-labelledby="hyt-chat-panel-title" hidden={!props.open}>
      <div className="panel-head" id="hyt-chat-panel-title">
        {text(props.ctx, "hyt.chat.panel.title")}
        <button
          className="icon-btn"
          type="button"
          aria-label={text(props.ctx, "hyt.chat.panel.close")}
          onClick={() => props.onClose()}
        >
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            aria-hidden="true"
          >
            <path d="m7 7 10 10M17 7 7 17" />
          </svg>
        </button>
      </div>

      <div className="panel-body">
        {props.session !== undefined && (
          <>
            <div className="subject">
              {props.session!.group ? (
                <GroupFace size={44} />
              ) : (
                <Face
                  name={members()[0]?.name ?? props.session!.name}
                  src={avatarOf(props.avatars, props.session!.avatar)}
                  size={44}
                />
              )}
              <div>
                <h3 className="subject-name">{props.session!.name}</h3>
                <div className="subject-meta">{meta()}</div>
              </div>
            </div>
            {members().length > 0 && (
              <>
                <div className="section">
                  {text(props.ctx, "hyt.chat.panel.members")}
                  <span>
                    {text(props.ctx, "hyt.chat.members.count", {
                      count: members().length,
                    })}
                  </span>
                </div>
                {members().map((member) => (
                  <div className="person">
                    <Face small name={member.name} src={avatarOf(props.avatars, member.headPath)} />
                    <div>
                      <div className="person-name">
                        {member.name}
                        {!props.session!.group && props.session!.online && (
                          <>
                            <span className="dot" aria-hidden="true" />
                            <span className="sr-only">{text(props.ctx, "hyt.chat.user.online")}</span>
                          </>
                        )}
                      </div>
                      {roleOf(member.name).length > 0 && <div className="person-role">{roleOf(member.name)}</div>}
                    </div>
                  </div>
                ))}
              </>
            )}
            <div className="section">
              {text(props.ctx, "hyt.chat.panel.files")}
              <span>
                {text(props.ctx, "hyt.chat.panel.file.count", {
                  count: files.length,
                })}
              </span>
            </div>
            {files.length > 0 ? (
              files.map((message) => (
                <button
                  className="person"
                  type="button"
                  style={{
                    width: "100%",
                    border: "0",
                    background: "none",
                    "text-align": "start",
                    cursor: "pointer",
                  }}
                  onClick={() => props.onOpenFile(message.filePath)}
                >
                  <Face small name={message.fileName || message.text} />
                  <div>
                    <div className="person-name">{message.fileName || message.text}</div>
                    <div className="person-role">{fileMeta(props.ctx, message)}</div>
                  </div>
                </button>
              ))
            ) : (
              <p className="panel-note">{text(props.ctx, "hyt.chat.panel.files.empty")}</p>
            )}
            <p className="panel-note">{text(props.ctx, "hyt.chat.panel.note")}</p>
          </>
        )}
      </div>
    </aside>
  )
}
function fileMeta(ctx: Context, message: MessageRow) {
  const sender = message.outgoing ? text(ctx, "hyt.chat.msg.self") : message.senderNick
  return [sender, clockOf(message.createdAt), sizeOf(message.fileSize)].filter((part) => part.length > 0).join(" · ")
}
