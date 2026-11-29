/** @jsxImportSource react */
import { clsx } from "clsx"
import type { Context } from "@aicraft/aix/gui"
import { useEffect, useMemo } from "react"
import type { AppCardField } from "../../src/chat/message.js"
import type { MergeItemRow, MessageRow, ReceiptPerson, ReceiptView } from "./contract.js"
import { text } from "./i18n.js"
import type { MenuTarget } from "./menu.js"
import { Face, avatarOf } from "./avatar.js"
import { CLAMP_AT, clockOf, dayLabel, sizeOf } from "./util.js"
type Row =
  | {
      kind: "day"
      key: string
      label: string
    }
  | {
      kind: "system"
      key: string
      body: string
    }
  | {
      kind: "divider"
      key: string
      label: string
    }
  | {
      kind: "message"
      key: string
      message: MessageRow
      grouped: boolean
      self: boolean
    }

/** 两行渲染出的内容是否相同；相同就让 `<For>` 继续沿用它上一轮的对象。 */
function sameRow(left: Row, right: Row) {
  if (left.kind !== right.kind) return false
  if (left.kind === "message" && right.kind === "message")
    return left.message === right.message && left.grouped === right.grouped && left.self === right.self
  if (left.kind === "system" && right.kind === "system") return left.body === right.body
  if (left.kind === "day" && right.kind === "day") return left.label === right.label
  if (left.kind === "divider" && right.kind === "divider") return left.label === right.label
  return false
}

/**
 * 消息流。
 *
 * 三条设计约束：
 * - 默认贴底，用户往上翻的时候不抢滚动位置；只有原本就在底部才跟随新消息。
 * - 连续同一个人 5 分钟内的消息并成一组，头像与名字只出现一次。
 * - 进入会话时的第一条未读前面画一道分界，之后 4 秒轮询不会把它重算掉。
 */
export function MessageStream(props: {
  ctx: Context
  messages: readonly MessageRow[]
  /** 单聊对方正在输入；群聊恒为 false。 */
  typing: boolean
  hasMore: boolean
  newMessageId: number
  loadingMore: boolean
  focusId: number | undefined
  onFocusDone: () => void
  onLatest: () => void
  onLoadMore: () => void
  avatars: Record<string, string>
  /** 当前会话 id：取回执名单要用。 */
  sessionId: string
  /** 回执版本号：收到新回执就变，弹窗据此重新取名单。 */
  receiptVersion: number
  onReceipts: (input: { sessionId: string; msgId: string; createdAt: number; retry?: boolean }) => Promise<ReceiptView>
  /** 取头像并入共享表；回执名单按需补人。 */
  onAvatars: (paths: readonly string[]) => void
  onMedia: (path: string, msgId: string) => Promise<string>
  onMerge: (input: { path: string; msgId: string }) => Promise<{
    items: readonly MergeItemRow[]
    error: string
  }>
  onMergeMedia: (url: string) => Promise<string>
  onOpenFile: (path: string) => void
  onOpenImage: (path: string) => void
  /** 右键消息：复制、看发送者资料。 */
  onMenu: (message: MessageRow, target: MenuTarget) => void
  /** 点发送者头像：资料卡片。 */
  onProfile: (message: MessageRow, element: HTMLElement) => void
  /** 右键发送者头像：资料 / 发消息 / 复制账号。 */
  onPersonMenu: (message: MessageRow, target: MenuTarget) => void
}) {
  let stream: HTMLDivElement | undefined
  const [atBottom, setAtBottom] = createSignal(true)
  /** 打开回执弹窗的那条消息；空表示弹窗关闭。 */
  const [receiptOf, setReceiptOf] = createSignal<MessageRow>()
  // 换了会话，原来那条消息的回执名单就不再属于当前视图，直接关掉弹窗。
  let lastSession = props.sessionId
  useEffect(() => {
    if (props.sessionId === lastSession) return
    lastSession = props.sessionId
    setReceiptOf(undefined)
  }, [])
  const scrollToBottom = () => {
    if (stream === undefined) return
    stream.scrollTop = stream.scrollHeight
    setAtBottom(true)
  }
  const nearBottom = () => {
    if (stream === undefined) return true
    return stream.scrollHeight - stream.scrollTop - stream.clientHeight < 48
  }
  useEffect(() => {
    scrollToBottom()
  }, [])

  // 只认「首尾 id + 条数」：轮询每次都推来新对象，按数组身份会一直重滚。
  const signature = useMemo(() => {
    const list = props.messages
    return `${list.length}:${list[0]?.id ?? 0}:${list[list.length - 1]?.id ?? 0}:${props.hasMore}`
  }, [])
  useEffect(() => {
    signature
    if (atBottom) scrollToBottom()
  }, [signature, atBottom])

  // 「正在输入」是流末尾临时长出来的一行：原本贴着底就跟着滚下去，否则会藏在视口下方看不到。
  useEffect(() => {
    if (props.typing && atBottom) scrollToBottom()
  }, [atBottom])
  useEffect(() => {
    const id = props.focusId
    if (id === undefined) return
    const target = stream?.querySelector<HTMLElement>(`[data-mid="${id}"]`)
    if (target !== null && target !== undefined) {
      target.scrollIntoView({
        block: "center",
      })
      target.dataset.flash = "true"
      window.setTimeout(() => {
        target.dataset.flash = "false"
      }, 1_700)
      setAtBottom(false)
    }
    props.onFocusDone()
  }, [])

  /**
   * 行对象按 key 复用。
   *
   * `<For>` 按引用做 diff；每轮都新建行对象就等于每轮重建整片消息（图片重新解码、展开态丢失、滚动跳一截）。
   * 内容没变的行沿用上一轮的对象，只有真正变化的那一行换新的。
   */
  const rowCache = new Map<string, Row>()
  const cachedRow = (row: Row): Row => {
    const old = rowCache.get(row.key)
    if (old !== undefined && sameRow(old, row)) return old
    rowCache.set(row.key, row)
    return row
  }
  const rows = useMemo(() => {
    const out: Row[] = []
    let lastDay = ""
    let previous: MessageRow | undefined
    for (const message of props.messages) {
      const day = dayLabel(props.ctx, message.createdAt)
      if (day !== lastDay) {
        out.push(
          cachedRow({
            kind: "day",
            key: `day:${message.createdAt}`,
            label: day,
          }),
        )
        lastDay = day
        previous = undefined
      }
      if (props.newMessageId > 0 && message.id === props.newMessageId) {
        const count = props.messages.filter((item) => item.id >= props.newMessageId).length
        out.push(
          cachedRow({
            kind: "divider",
            key: `divider:${message.id}`,
            label: text(props.ctx, "hyt.chat.messages.divider", {
              count,
            }),
          }),
        )
        previous = undefined
      }
      if (message.kind === "recall" || message.kind === "notice") {
        out.push(
          cachedRow({
            kind: "system",
            key: `sys:${message.id}`,
            body: systemLine(props.ctx, message),
          }),
        )
        previous = undefined
        continue
      }
      const grouped =
        previous !== undefined &&
        !message.outgoing &&
        previous.sender === message.sender &&
        message.createdAt - previous.createdAt <= 5 * 60_000
      out.push(
        cachedRow({
          kind: "message",
          key: `msg:${message.id}`,
          message,
          grouped,
          self: message.outgoing,
        }),
      )
      previous = message
    }
    // 翻页、切会话后，离开这一页的行不再需要缓存。
    const keys = new Set(out.map((row) => row.key))
    for (const key of rowCache.keys()) if (!keys.has(key)) rowCache.delete(key)
    return out
  }, [])
  return (
    <>
      <div className="stream-wrap">
        <div
          className="stream"
          ref={stream}
          role="log"
          aria-live="polite"
          aria-label={text(props.ctx, "hyt.chat.side.title")}
          onScroll={() => setAtBottom(nearBottom())}
        >
          <div className="flow">
            {props.hasMore && (
              <button className="more" type="button" disabled={props.loadingMore} onClick={() => props.onLoadMore()}>
                {props.loadingMore
                  ? text(props.ctx, "hyt.chat.messages.loadingMore")
                  : text(props.ctx, "hyt.chat.messages.loadMore")}
              </button>
            )}

            {props.messages.length === 0 && <p className="system">{text(props.ctx, "hyt.chat.messages.empty")}</p>}

            {rows.map((row) => {
              if (row.kind === "day") return <div className="stamp">{row.label}</div>
              if (row.kind === "divider") return <div className="divider">{row.label}</div>
              if (row.kind === "system") return <p className="system">{row.body}</p>
              return (
                <Message
                  ctx={props.ctx}
                  message={row.message}
                  grouped={row.grouped}
                  self={row.self}
                  avatars={props.avatars}
                  onMedia={props.onMedia}
                  onMerge={props.onMerge}
                  onMergeMedia={props.onMergeMedia}
                  onOpenFile={props.onOpenFile}
                  onOpenImage={props.onOpenImage}
                  onMenu={props.onMenu}
                  onProfile={props.onProfile}
                  onPersonMenu={props.onPersonMenu}
                  onReceipt={() => setReceiptOf(row.message)}
                />
              )
            })}

            {props.typing && (
              <p className="typing" role="status" aria-live="polite">
                <span className="typing-dots" aria-hidden="true">
                  <i />
                  <i />
                  <i />
                </span>
                {text(props.ctx, "hyt.chat.typing")}
              </p>
            )}
          </div>
        </div>

        {!atBottom && (
          <button
            className="jump"
            type="button"
            onClick={() => {
              scrollToBottom()
              props.onLatest()
            }}
          >
            {text(props.ctx, "hyt.chat.jump.latest")}
          </button>
        )}
      </div>

      {receiptOf && (
        <ReceiptDialog
          ctx={props.ctx}
          sessionId={props.sessionId}
          message={receiptOf}
          version={props.receiptVersion}
          onFetch={props.onReceipts}
          avatars={props.avatars}
          onAvatars={props.onAvatars}
          onClose={() => setReceiptOf(undefined)}
        />
      )}
    </>
  )
}

/** 一条消息：按类型挑气泡、胶囊、文件卡或合并转发。 */
function Message(props: {
  ctx: Context
  message: MessageRow
  grouped: boolean
  self: boolean
  avatars: Record<string, string>
  onMedia: (path: string, msgId: string) => Promise<string>
  onMerge: (input: { path: string; msgId: string }) => Promise<{
    items: readonly MergeItemRow[]
    error: string
  }>
  /** 取合并消息里的图片：主进程按下载地址代取，返回 data URL。 */
  onMergeMedia: (url: string) => Promise<string>
  onOpenFile: (path: string) => void
  onOpenImage: (path: string) => void
  onMenu: (message: MessageRow, target: MenuTarget) => void
  onProfile: (message: MessageRow, element: HTMLElement) => void
  onPersonMenu: (message: MessageRow, target: MenuTarget) => void
  /** 打开这条消息的已读回执弹窗。 */
  onReceipt: () => void
}) {
  const [expanded, setExpanded] = createSignal(false)
  /** 应用卡片字段较多（告警常带十几项）：默认只列前几条，其余展开看。 */
  const [cardOpen, setCardOpen] = createSignal(false)
  const [merge, setMerge] = createSignal<
    | {
        items: readonly MergeItemRow[]
        error: string
      }
    | undefined
  >()
  const [merging, setMerging] = createSignal(false)
  const [mergeOpen, setMergeOpen] = createSignal(false)
  const body = () => props.message.text.trim()
  const clamped = () => body().length > CLAMP_AT && !expanded
  const long = () => body().length > CLAMP_AT
  const openMerge = async () => {
    if (merging) return
    if (merge === undefined) {
      setMerging(true)
      setMerge(
        await props.onMerge({
          path: props.message.filePath,
          msgId: props.message.msgId,
        }),
      )
      setMerging(false)
    }
    setMergeOpen(true)
  }
  return (
    <div
      className="msg"
      data-mid={props.message.id}
      data-grouped={props.grouped ? "true" : undefined}
      data-self={props.self ? "true" : undefined}
      tabIndex={0}
      onContextMenu={(event) => props.onMenu(props.message, event)}
      onKeyDown={(event) => {
        if (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) {
          event.preventDefault()
          props.onMenu(props.message, event.currentTarget)
        }
      }}
    >
      {!props.self && (
        <>
          {/* 头像单独响应点击与右键；键盘用户先聚焦它，再按 Shift+F10。 */}
          <button
            className="msg-face-btn"
            type="button"
            aria-label={props.message.senderNick || props.message.sender}
            onClick={(event) => props.onProfile(props.message, event.currentTarget)}
            onContextMenu={(event) => {
              event.preventDefault()
              event.stopPropagation()
              props.onPersonMenu(props.message, event)
            }}
            onKeyDown={(event) => {
              if (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) {
                event.preventDefault()
                event.stopPropagation()
                props.onPersonMenu(props.message, event.currentTarget)
              }
            }}
          >
            <Face
              className="msg-face"
              // 应用消息的「头像」就是应用自己的图标；没有图标时退回应用名首字。
              name={props.message.app?.name || props.message.senderNick || props.message.sender}
              src={avatarOf(props.avatars, props.message.senderHead)}
            />
          </button>
        </>
      )}
      <div className="msg-body">
        {!props.grouped && (
          <div className="msg-meta">
            <span className="msg-name">
              {props.self ? text(props.ctx, "hyt.chat.msg.self") : props.message.senderNick || props.message.sender}
            </span>
            <span className="msg-time">{clockOf(props.message.createdAt)}</span>
          </div>
        )}

        {props.message.kind === "text" && (
          <div
            className="bubble"
            className={clsx({
              "bubble--block": long(),
              "bubble--prose": long(),
            })}
          >
            <span className="bubble-text" data-clamped={clamped() ? "true" : undefined}>
              <Rich ctx={props.ctx} body={body()} names={props.message.atNames} atMe={props.message.atMe} />
            </span>
            {long() && (
              <button className="expand" type="button" onClick={() => setExpanded(!expanded)}>
                {expanded
                  ? text(props.ctx, "hyt.chat.msg.collapse")
                  : text(props.ctx, "hyt.chat.msg.expandLong", {
                      count: body().length,
                    })}
              </button>
            )}
          </div>
        )}

        {props.message.kind === "image" && (
          <div className="bubble bubble--block bubble--w">
            {body().length > 0 && (
              <Rich ctx={props.ctx} body={body()} names={props.message.atNames} atMe={props.message.atMe} />
            )}
            <div className="shots">
              <Shot
                ctx={props.ctx}
                path={props.message.filePath}
                msgId={props.message.msgId}
                onMedia={props.onMedia}
                onOpen={props.onOpenImage}
              />
            </div>
          </div>
        )}

        {props.message.kind === "file" && (
          <div className="bubble bubble--block bubble--w">
            {body().length > 0 && (
              <Rich ctx={props.ctx} body={body()} names={props.message.atNames} atMe={props.message.atMe} />
            )}
            <div className="file">
              <span className="file-mark" aria-hidden="true">
                {fileMark(props.message.fileName)}
              </span>
              <span className="file-text">
                <span className="file-name">
                  {props.message.fileName || body() || text(props.ctx, "hyt.chat.msg.file.open")}
                </span>
                <span className="file-size">{fileMeta(props.ctx, props.message)}</span>
              </span>
            </div>
          </div>
        )}

        {props.message.app && (
          <div className="app-card">
            <div className="app-card-head">
              <span className="app-card-name">{props.message.app.name || props.message.senderNick}</span>
              <span className="app-card-tag">{text(props.ctx, "hyt.chat.msg.app.tag")}</span>
            </div>
            {props.message.app.title.length > 0 && <p className="app-card-title">{props.message.app.title}</p>}
            {props.message.app.fields.length > 0 && (
              <>
                <dl className="app-card-fields">
                  {cardFields(props.message.app.fields, cardOpen).map((field) => (
                    <div className="app-card-field">
                      <dt>{field.key}</dt>
                      <dd>{field.value}</dd>
                    </div>
                  ))}
                </dl>
                {props.message.app.fields.length > CARD_FIELDS && (
                  <button className="app-card-more" type="button" onClick={() => setCardOpen(!cardOpen)}>
                    {cardOpen
                      ? text(props.ctx, "hyt.chat.msg.app.less")
                      : text(props.ctx, "hyt.chat.msg.app.more", {
                          count: props.message.app.fields.length - CARD_FIELDS,
                        })}
                  </button>
                )}
              </>
            )}
          </div>
        )}

        {(props.message.kind === "voice" || props.message.kind === "video" || props.message.kind === "call") && (
          <div className="capsule">
            {props.message.kind === "voice" && (
              <span className="wave" aria-hidden="true">
                <i />
                <i />
                <i />
                <i />
              </span>
            )}
            <span>{capsuleLabel(props.ctx, props.message.kind)}</span>
            {props.message.filePath.length > 0 ? (
              <button type="button" onClick={() => props.onOpenFile(props.message.filePath)}>
                {text(props.ctx, "hyt.chat.msg.reveal")}
              </button>
            ) : (
              <span className="hint">{text(props.ctx, "hyt.chat.msg.clientOnly")}</span>
            )}
          </div>
        )}

        {props.message.kind === "merge" && (
          <>
            <button className="merge-card" type="button" onClick={() => void openMerge()}>
              <span className="merge-title">{mergeTitle(props.ctx, props.message)}</span>
              {(props.message.merge?.lines.length ?? 0) > 0 ? (
                (props.message.merge?.lines ?? []).map((line) => <span className="merge-text">{line}</span>)
              ) : (
                <span className="merge-text">{props.message.text || text(props.ctx, "hyt.chat.msg.merge.open")}</span>
              )}
            </button>
            {mergeOpen && merge !== undefined && (
              <MergeDialog
                ctx={props.ctx}
                message={props.message}
                result={merge!}
                onMedia={props.onMergeMedia}
                onClose={() => setMergeOpen(false)}
              />
            )}
          </>
        )}

        {props.message.kind === "other" && (
          <div className="unknown">
            {text(props.ctx, "hyt.chat.msg.unsupported")}
            {body().length > 0 && <b> · {body()}</b>}
          </div>
        )}

        {/* 回执：只有自己发出的消息挂一行；它是常驻说明，不是悬浮工具栏。 */}
        {props.message.receipt && (
          <button
            className="receipt-line"
            type="button"
            data-kind={props.message.receipt.available ? "read" : "unavailable"}
            title={text(props.ctx, "hyt.chat.receipt.open")}
            onClick={() => props.onReceipt()}
          >
            <ReceiptLabel ctx={props.ctx} value={props.message.receipt} />
          </button>
        )}
      </div>
    </div>
  )
}

/** 回执入口的一行文案：群聊报人数，单聊报状态，拿不到就直说拿不到。 */
function ReceiptLabel(props: {
  ctx: Context
  value: {
    available: boolean
    group: boolean
    read: number
    unread: number
  }
}) {
  return props.value.available ? (
    props.value.group ? (
      props.value.read > 0 ? (
        <>
          <b>
            {text(props.ctx, "hyt.chat.receipt.read", {
              count: props.value.read,
            })}
          </b>
          {props.value.unread > 0
            ? ` · ${text(props.ctx, "hyt.chat.receipt.unread", {
                count: props.value.unread,
              })}`
            : ""}
        </>
      ) : (
        <>
          {text(props.ctx, "hyt.chat.receipt.none")}
          {props.value.unread > 0
            ? ` · ${text(props.ctx, "hyt.chat.receipt.unread", {
                count: props.value.unread,
              })}`
            : ""}
        </>
      )
    ) : (
      <>{text(props.ctx, props.value.read > 0 ? "hyt.chat.receipt.direct.read" : "hyt.chat.receipt.direct.unread")}</>
    )
  ) : (
    <>{text(props.ctx, "hyt.chat.receipt.unavailable")}</>
  )
}

/**
 * 已读回执弹窗：未读在上、已读在下，都带头像与名字；已读区带时间。
 *
 * 打开期间收到新回执只合并、不重排：同账号的人沿用上一次的对象，
 * `For` 不会重建已经渲染的行，未读的人挪到已读段时也只会移动这一条。
 */
/** 卡片与弹窗的标题：UserData 给的「XX和YY的消息记录」，没有就说「合并转发」。 */
function mergeTitle(ctx: Context, message: MessageRow) {
  const title = message.merge?.title ?? ""
  return title.length > 0 ? title : text(ctx, "hyt.chat.msg.merge")
}

/** 合并消息弹窗：把 txt 解出的条目逐条列出，图片由主进程按下载地址代取后内联。 */
function MergeDialog(props: {
  ctx: Context
  message: MessageRow
  result: {
    items: readonly MergeItemRow[]
    error: string
  }
  onMedia: (url: string) => Promise<string>
  onClose: () => void
}) {
  let dialog: HTMLDivElement | undefined
  /** 打开弹窗的卡片：关闭时把焦点还回去，与回执弹窗同一做法。 */
  let opener: Element | null = null
  useEffect(() => {
    opener = document.activeElement
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") props.onClose()
    }
    window.addEventListener("keydown", onKey)
    useEffect(() => {
      return () => {
        window.removeEventListener("keydown", onKey)
        if (opener instanceof HTMLElement && opener.isConnected) opener.focus()
      }
    }, [])
    dialog?.focus()
  }, [])
  return (
    <div
      className="receipt-veil"
      onClick={(event) => {
        if (event.target === event.currentTarget) props.onClose()
      }}
    >
      <div
        className="receipt merge-dialog"
        role="dialog"
        aria-modal="true"
        aria-label={mergeTitle(props.ctx, props.message)}
        tabIndex={-1}
        ref={dialog}
      >
        <div className="receipt-head">
          <strong>{mergeTitle(props.ctx, props.message)}</strong>
          <span className="sum">
            {text(props.ctx, "hyt.chat.msg.merge.count", {
              count: props.result.items.length,
            })}
          </span>
          <button
            className="x"
            type="button"
            aria-label={text(props.ctx, "hyt.chat.receipt.close")}
            onClick={props.onClose}
          >
            ×
          </button>
        </div>
        {props.result.error.length === 0 ? (
          props.result.items.length > 0 ? (
            <div className="merge-body">
              {props.result.items.map((item) => (
                <div className="md-item">
                  <div className="md-who">
                    {item.account}
                    {item.time > 0 && <span className="md-time">{clockOf(item.time)}</span>}
                  </div>
                  {item.kind === "image" ? (
                    <>
                      <MergeShot ctx={props.ctx} url={item.remoteUrl} onMedia={props.onMedia} />
                      {item.content.length > 0 && <p className="md-text">{item.content}</p>}
                    </>
                  ) : (
                    <p className="md-text">{item.content || item.title}</p>
                  )}
                </div>
              ))}
            </div>
          ) : (
            <p className="merge-error">{text(props.ctx, "hyt.chat.msg.merge.empty")}</p>
          )
        ) : (
          <p className="merge-error">{props.result.error}</p>
        )}
      </div>
    </div>
  )
}

/** 合并消息里的一张图：取不到（离线地址失效、未登录）就退回 [图片] 占位，不blocking 其余内容。 */
function MergeShot(props: { ctx: Context; url: string; onMedia: (url: string) => Promise<string> }) {
  const [src, setSrc] = createSignal("")
  useEffect(() => {
    const url = props.url
    if (url.length === 0) return
    void props.onMedia(url).then(setSrc)
  }, [])
  return src.length > 0 ? (
    <img className="md-shot" src={src} alt="" />
  ) : (
    <p className="md-text">{text(props.ctx, "hyt.chat.msg.merge.image")}</p>
  )
}
function ReceiptDialog(props: {
  ctx: Context
  sessionId: string
  message: MessageRow
  /** 回执版本号：变一次就重新取一次名单。 */
  version: number
  onFetch: (input: { sessionId: string; msgId: string; createdAt: number; retry?: boolean }) => Promise<ReceiptView>
  avatars: Record<string, string>
  onAvatars: (paths: readonly string[]) => void
  onClose: () => void
}) {
  const [data, setData] = createSignal<ReceiptView>()
  const [query, setQuery] = createSignal("")
  const [error, setError] = createSignal("")
  const [retrying, setRetrying] = createSignal(false)
  let dialog: HTMLDivElement | undefined
  /** 打开弹窗的那个回执入口：关闭时把焦点还回去，键盘用户不会掉到页面顶部。 */
  let opener: Element | null = null
  const apply = (next: ReceiptView) => {
    // 名单里的头像与消息流、成员列表同一来源，先请求再渲染。
    props.onAvatars([...next.read, ...next.unread].map((person) => person.head))
    const previous = data
    if (previous === undefined) {
      setData(next)
      return
    }
    const known = new Map([...previous.read, ...previous.unread].map((person) => [person.account, person]))
    // 同一个人、同一时间才复用旧对象；从「未读」挪到「已读」时必须换成带时间的对象。
    const keep = (list: readonly ReceiptPerson[]) =>
      list.map((person) => {
        const old = known.get(person.account)
        return old !== undefined && old.at === person.at && old.name === person.name ? old : person
      })
    setData({
      ...next,
      read: keep(next.read),
      unread: keep(next.unread),
    })
  }
  const fetch = (retry: boolean) => {
    setRetrying(true)
    void props
      .onFetch({
        sessionId: props.sessionId,
        msgId: props.message.msgId,
        createdAt: props.message.createdAt,
        retry,
      })
      .then((next) => {
        apply(next)
        setError("")
      })
      .catch((cause: unknown) => setError(cause instanceof Error ? cause.message : String(cause)))
      .then(() => setRetrying(false))
  }
  useEffect(() => {
    // 只依赖版本号与消息 id：轮询推来的新对象不该让弹窗重新请求。
    void props.version
    void props.message.msgId
    fetch(false)
  }, [])
  useEffect(() => {
    opener = document.activeElement
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") props.onClose()
    }
    window.addEventListener("keydown", onKey)
    useEffect(() => {
      return () => {
        window.removeEventListener("keydown", onKey)
        if (opener instanceof HTMLElement && opener.isConnected) opener.focus()
      }
    }, [])
    dialog?.focus()
  }, [])
  const matches = (person: ReceiptPerson) => {
    const needle = query.trim().toLowerCase()
    if (needle.length === 0) return true
    return person.name.toLowerCase().includes(needle) || person.account.toLowerCase().includes(needle)
  }
  const people = (list: readonly ReceiptPerson[], unread: boolean) => (
    <ul className="people">
      {list.map((person) => (
        <li data-unread={unread ? "true" : undefined}>
          <Face className="pface" name={person.name} src={avatarOf(props.avatars, person.head)} />
          <span className="pname">{person.name}</span>
          <span className="pside">{unread ? text(props.ctx, "hyt.chat.receipt.unreadTag") : clockOf(person.at)}</span>
        </li>
      ))}
    </ul>
  )
  return (
    <div
      className="receipt-veil"
      onClick={(event) => {
        if (event.target === event.currentTarget) props.onClose()
      }}
    >
      <div
        className="receipt"
        role="dialog"
        aria-modal="true"
        aria-label={text(props.ctx, "hyt.chat.receipt.title")}
        tabIndex={-1}
        ref={dialog}
      >
        <div className="receipt-head">
          <strong>{text(props.ctx, "hyt.chat.receipt.title")}</strong>
          {/* 汇总只在群聊且可用时出现：单聊内容就一个人，不可用时标题已说明。 */}
          {data && data.available && data.group && (
            <span className="sum">
              <ReceiptLabel
                ctx={props.ctx}
                value={{
                  available: data.available,
                  group: data.group,
                  read: data.read.length,
                  unread: data.unread.length,
                }}
              />
            </span>
          )}
          <button
            className="x"
            type="button"
            aria-label={text(props.ctx, "hyt.chat.receipt.close")}
            onClick={props.onClose}
          >
            ×
          </button>
        </div>

        {data ? (
          data.available ? (
            <>
              {data.group && data.read.length + data.unread.length > 6 && (
                <input
                  className="receipt-search"
                  type="search"
                  value={query}
                  placeholder={text(props.ctx, "hyt.chat.receipt.search")}
                  aria-label={text(props.ctx, "hyt.chat.receipt.search")}
                  onInput={(event) => setQuery(event.currentTarget.value)}
                />
              )}
              <div className="receipt-body">
                {data.unread.filter(matches).length > 0 && (
                  <>
                    {data.group && <p className="pgroup">{text(props.ctx, "hyt.chat.receipt.section.unread")}</p>}
                    {people(data.unread.filter(matches), true)}
                  </>
                )}
                {data.read.filter(matches).length > 0 && (
                  <>
                    {data.group && <p className="pgroup">{text(props.ctx, "hyt.chat.receipt.section.read")}</p>}
                    {people(data.read.filter(matches), false)}
                  </>
                )}
                {data.read.filter(matches).length + data.unread.filter(matches).length === 0 && (
                  <p className="receipt-state">
                    {query.trim().length > 0
                      ? text(props.ctx, "hyt.chat.receipt.noMatch")
                      : text(props.ctx, "hyt.chat.receipt.empty")}
                  </p>
                )}
              </div>
              <p className="receipt-foot">
                {data.group
                  ? text(props.ctx, "hyt.chat.receipt.foot")
                  : text(props.ctx, "hyt.chat.receipt.direct.foot")}
              </p>
            </>
          ) : (
            <div className="receipt-state">
              <p>{text(props.ctx, "hyt.chat.receipt.unavailable.hint")}</p>
              <button className="receipt-retry" type="button" disabled={retrying} onClick={() => fetch(true)}>
                {retrying ? text(props.ctx, "hyt.chat.receipt.loading") : text(props.ctx, "hyt.chat.receipt.retry")}
              </button>
            </div>
          )
        ) : (
          <p className="receipt-state">{error.length > 0 ? error : text(props.ctx, "hyt.chat.receipt.loading")}</p>
        )}
      </div>
    </div>
  )
}

/** 正文里的 @ 高亮：@我 的整块先涂红，其余按 atNames 逐个匹配。 */
function Rich(props: { ctx: Context; body: string; names: readonly string[]; atMe: boolean }) {
  const parts = useMemo(() => {
    const names = props.names.filter((name) => name.length > 0)
    const needles = names.map((name) => `@${name}`)
    if (props.atMe && !needles.some((needle) => props.body.includes(needle))) needles.push("@所有人")
    if (needles.length === 0)
      return [
        {
          body: props.body,
          at: false,
        },
      ]
    const pattern = new RegExp(`(${needles.map(escapeRegExp).join("|")})`, "g")
    return props.body
      .split(pattern)
      .filter((part) => part.length > 0)
      .map((part) => ({
        body: part,
        at: needles.includes(part),
      }))
  }, [])
  return <>{parts.map((part) => (part.at ? <span className="at">{part.body}</span> : <>{part.body}</>))}</>
}
function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
}

/** 图片格子：读本地文件，读不到就退回设计稿里的色块占位。 */
function Shot(props: {
  ctx: Context
  path: string
  /** 本地没有文件时主进程按它向服务端补下载。 */
  msgId: string
  onMedia: (path: string, msgId: string) => Promise<string>
  onOpen: (path: string) => void
}) {
  // 键里带上消息 id：补下载完成后 path 会变，那时应当再读一次。
  const [src] = createResource(
    () => `${props.msgId}\u0000${props.path}`,
    () => props.onMedia(props.path, props.msgId),
  )
  /** 读到了地址但解码失败：一样退回色块，不要浏览器默认的破图图标。 */
  const [broken, setBroken] = createSignal(false)
  useEffect(() => {
    src
    setBroken(false)
  }, [src])
  return (
    <button
      className="shot"
      type="button"
      aria-label={text(props.ctx, "hyt.chat.msg.image.open")}
      data-hue="a"
      disabled={props.path.length === 0}
      onClick={() => props.onOpen(props.path)}
    >
      {src !== undefined && !broken ? (
        <img src={src} alt="" onError={() => setBroken(true)} />
      ) : (
        text(props.ctx, "hyt.chat.msg.image.missing")
      )}
    </button>
  )
}

/** 应用卡片折叠时最多显示的字段数。 */
const CARD_FIELDS = 4
function cardFields(fields: readonly AppCardField[], open: boolean) {
  return open ? fields : fields.slice(0, CARD_FIELDS)
}
function fileMark(name: string) {
  const extension = name.includes(".") ? name.slice(name.lastIndexOf(".") + 1).toLowerCase() : ""
  if (extension.length === 0) return "件"
  const labels: Readonly<Record<string, string>> = {
    xlsx: "表",
    xls: "表",
    csv: "表",
    doc: "文",
    docx: "文",
    pdf: "PDF",
    ppt: "演",
    pptx: "演",
    zip: "包",
    rar: "包",
    png: "图",
    jpg: "图",
    jpeg: "图",
  }
  return labels[extension] ?? extension.slice(0, 3).toUpperCase()
}
function fileMeta(ctx: Context, message: MessageRow) {
  const size = sizeOf(message.fileSize)
  const sender = message.outgoing ? text(ctx, "hyt.chat.msg.self") : message.senderNick
  return [size, sender, clockOf(message.createdAt)].filter((part) => part.length > 0).join(" · ")
}
function capsuleLabel(ctx: Context, kind: MessageRow["kind"]) {
  if (kind === "voice") return text(ctx, "hyt.chat.msg.voice.short")
  if (kind === "video") return text(ctx, "hyt.chat.msg.video.short")
  return text(ctx, "hyt.chat.msg.call.short")
}
function systemLine(ctx: Context, message: MessageRow) {
  if (message.kind === "notice") return message.text
  const name = message.outgoing ? text(ctx, "hyt.chat.msg.self") : message.senderNick || message.sender
  return text(ctx, "hyt.chat.msg.recallBy", {
    name,
  })
}
